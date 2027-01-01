//! Copies of the data file, made while the app runs. Each is a whole database that opens by itself.

use crate::db::{self, Db};
use rusqlite::backup::{Backup as Pages, StepResult};
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use std::fs;
use std::hash::{BuildHasher, RandomState};
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// How many copies of each kind are kept.
const DAILY: usize = 30;
const ASKED: usize = 10;
const BEFORE_UPDATE: usize = 5;
const BEFORE_RESTORE: usize = 5;
const A_DAY: Duration = Duration::from_secs(24 * 60 * 60);
const AN_HOUR: Duration = Duration::from_secs(60 * 60);

const DAMAGED: &str = "That copy is damaged, so nothing was changed.";
const NEWER: &str =
    "That copy was made by a newer Trackitari. Install the newest version to go back to it.";

type Answer<T> = Result<T, String>;

#[derive(Serialize, Debug, PartialEq)]
pub struct Backup {
    pub name: String,
    pub bytes: u64,
    /// Seconds since 1970.
    pub at: u64,
    /// What is in it. Nothing when it couldn't be opened to count.
    pub entries: Option<u64>,
    pub clients: Option<u64>,
    /// The first word of its name: `day`, `update`, `restore` or `asked`.
    pub why: String,
}

fn folder_for(data: &Path) -> PathBuf {
    data.with_file_name("backups")
}

fn failed(what: &str) -> impl Fn(std::io::Error) -> String + '_ {
    move |e| format!("{what}: {e}.")
}

fn seconds_of(moment: SystemTime) -> Answer<u64> {
    moment
        .duration_since(SystemTime::UNIX_EPOCH)
        .map(|since| since.as_secs())
        .map_err(|e| format!("This computer's clock is set before 1970: {e}."))
}

fn read_only(copy: &Path) -> rusqlite::Result<Connection> {
    Connection::open_with_flags(copy, OpenFlags::SQLITE_OPEN_READ_ONLY)
}

/// Opens a copy and asks SQLite whether every page and link in it is sound.
fn check(copy: &Path) -> Answer<()> {
    let db = read_only(copy).map_err(|e| e.to_string())?;
    let said: String = db
        .pragma_query_value(None, "integrity_check", |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if said == "ok" { Ok(()) } else { Err(said) }
}

/// A copy gets its name in a folder only once it is whole, checked and on the disk.
fn save_whole(folder: &Path, name: &str, write: impl FnOnce(&Path) -> Answer<()>) -> Answer<()> {
    let half = folder.join(format!("{name}.tmp"));
    let _ = fs::remove_file(&half);
    let saved = write(&half).and_then(|()| {
        check(&half).map_err(|e| format!("The backup came out damaged: {e}."))?;
        fs::File::options()
            .write(true)
            .open(&half)
            .and_then(|f| f.sync_all())
            .and_then(|()| fs::rename(&half, folder.join(name)))
            .map_err(failed("The backup didn't save"))
    });
    if saved.is_err() {
        let _ = fs::remove_file(&half);
    }
    saved
}

fn open_data(data: &Path) -> Answer<Connection> {
    let unopened = |e: rusqlite::Error| format!("Your data didn't open: {e}.");
    let db = Connection::open(data).map_err(unopened)?;
    db.busy_timeout(Duration::from_secs(10)).map_err(unopened)?;
    Ok(db)
}

/// Copies the data as it was last saved.
fn copy(data: &Path, name: &str) -> Answer<()> {
    let folder = folder(data)?;
    let db = open_data(data)?;
    save_whole(&folder, name, |half| {
        db.execute("vacuum into ?", [half.to_string_lossy()])
            .map(drop)
            .map_err(|e| format!("The backup didn't finish: {e}."))
    })
}

/// The folder the person chose to have each copy in a second time.
fn second_place(data: &Path) -> Answer<Option<PathBuf>> {
    let chosen: String = open_data(data)?
        .query_row("select second_folder from business", [], |r| r.get(0))
        .map_err(|e| format!("Your second place couldn't be looked up: {e}."))?;
    Ok((!chosen.is_empty()).then(|| PathBuf::from(chosen)))
}

/// This computer's name, to keep its copies apart from another's in the same second place.
fn computer() -> String {
    let named = ["COMPUTERNAME", "HOSTNAME"]
        .iter()
        .find_map(|name| std::env::var(name).ok())
        .or_else(|| fs::read_to_string("/etc/hostname").ok())
        .unwrap_or_default();
    let clean: String = named
        .trim()
        .chars()
        .filter(|c| c.is_alphanumeric() || "-_".contains(*c))
        .collect();
    if clean.is_empty() {
        "This computer".into()
    } else {
        clean
    }
}

/// A few letters that are this installation's alone, kept beside the data and not in it: two computers
/// may have one name, and data carried to another computer would take them along.
fn installation(data: &Path) -> Answer<String> {
    let kept = data.with_file_name("installation.txt");
    let unnamed = failed("This installation couldn't be told from others");
    match fs::read_to_string(&kept) {
        Ok(id) if !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric()) => return Ok(id),
        Err(e) if e.kind() != ErrorKind::NotFound => return Err(unnamed(e)),
        _ => {}
    }
    // Seeded by the system each time, which is as much chance as a name needs.
    let id = format!("{:08x}", RandomState::new().hash_one(&kept) as u32);
    fs::write(&kept, &id).map_err(unnamed)?;
    Ok(id)
}

/// Where this installation's copies go in the folder that was chosen. Every other folder there is
/// another's, and is never counted or cleared.
fn folder_in(data: &Path, chosen: &Path) -> Answer<PathBuf> {
    let own = format!("{}-{}", computer(), installation(data)?);
    Ok(chosen.join("Trackitari").join(own))
}

/// The chosen folder is never made here: with its drive away, that would make it on this computer.
fn save_in(data: &Path, chosen: &Path, name: &str, kind: &str, most: usize) -> Answer<()> {
    if !chosen.is_dir() {
        return Err("That folder isn't there.".into());
    }
    let copy = folder_for(data).join(name);
    let folder = folder_in(data, chosen)?;
    fs::create_dir_all(&folder).map_err(failed("The folder Trackitari couldn't be made"))?;
    save_whole(&folder, name, |half| {
        fs::copy(copy, half)
            .map(drop)
            .map_err(failed("The backup didn't save"))
    })?;
    keep_newest(&folder, kind, most)
}

/// A copy on this computer, and in the second place when there is one. The first stays when the
/// second fails.
fn copy_to_both(data: &Path, name: &str, kind: &str, most: usize) -> Answer<()> {
    copy(data, name)?;
    after_copy(data, name, kind, most)
}

/// What follows a copy on this computer: clearing old ones, and the second place. A network drive that
/// doesn't answer can hold this up for as long as it likes.
fn after_copy(data: &Path, name: &str, kind: &str, most: usize) -> Answer<()> {
    // Old copies that won't go mustn't keep the new one from the second place.
    let cleared = keep_newest(&folder_for(data), kind, most);
    if let Some(chosen) = second_place(data)? {
        save_in(data, &chosen, name, kind, most).map_err(|e| {
            format!(
                "The copy is on this computer, but something went wrong in your second place, {}. {e}",
                chosen.display()
            )
        })?;
    }
    cleared
}

fn count(copy: &Path, table: &str) -> Option<u64> {
    let db = read_only(copy).ok()?;
    db.query_row(&format!("select count(*) from {table}"), [], |r| r.get(0))
        .ok()
}

struct Found {
    name: String,
    bytes: u64,
    at: u64,
}

/// The copies in a folder, the newest first, without opening any of them.
fn files_in(folder: &Path) -> Answer<Vec<Found>> {
    if !folder.exists() {
        return Ok(Vec::new());
    }
    let unread = failed("Your backups couldn't be read");
    let mut found = Vec::new();
    for file in fs::read_dir(folder).map_err(&unread)? {
        let file = file.map_err(&unread)?;
        let name = file.file_name().to_string_lossy().into_owned();
        if !name.ends_with(".db") {
            continue;
        }
        let about = file.metadata().map_err(&unread)?;
        let at = about
            .modified()
            .ok()
            .and_then(|t| seconds_of(t).ok())
            .unwrap_or(0);
        found.push(Found {
            name,
            bytes: about.len(),
            at,
        });
    }
    found.sort_by(|a, b| (b.at, &b.name).cmp(&(a.at, &a.name)));
    Ok(found)
}

/// Every copy on this computer, the newest first.
pub fn list(data: &Path) -> Answer<Vec<Backup>> {
    let folder = folder_for(data);
    let about = |Found { name, bytes, at }| {
        let count = |table| count(&folder.join(&name), table);
        Backup {
            why: name.split('-').next().unwrap_or_default().to_owned(),
            bytes,
            at,
            entries: count("time_entries"),
            clients: count("clients"),
            name,
        }
    };
    Ok(files_in(&folder)?.into_iter().map(about).collect())
}

/// Clears copies cut off half-way, such as by a power cut. One made in the last hour may still be
/// being written.
fn clear_half_made(folder: &Path) -> Answer<()> {
    let unread = failed("Your backups couldn't be read");
    for file in fs::read_dir(folder).map_err(&unread)? {
        let file = file.map_err(&unread)?;
        let half_made = file.file_name().to_string_lossy().ends_with(".db.tmp");
        let old = file
            .metadata()
            .and_then(|about| about.modified())
            .is_ok_and(|at| at.elapsed().is_ok_and(|age| age > AN_HOUR));
        if half_made && old {
            fs::remove_file(file.path())
                .map_err(failed("A half-made backup couldn't be cleared"))?;
        }
    }
    Ok(())
}

/// Keeps that many of a kind, and nothing half-made.
fn keep_newest(folder: &Path, kind: &str, most: usize) -> Answer<()> {
    clear_half_made(folder)?;
    let old = files_in(folder)?
        .into_iter()
        .filter(|file| file.name.starts_with(kind))
        .skip(most);
    for file in old {
        fs::remove_file(folder.join(file.name))
            .map_err(failed("An old backup couldn't be cleared"))?;
    }
    Ok(())
}

/// Makes today's copy on this computer, unless one was made in the last day, and says its name. Then
/// `finish_daily` has the rest to do.
pub fn daily(data: &Path, now: SystemTime) -> Answer<Option<String>> {
    let seconds = seconds_of(now)?;
    let newest = files_in(&folder_for(data))?
        .into_iter()
        .find(|file| file.name.starts_with("day-"));
    // A clock that was set back must not stop the copies, so only a recent past counts.
    if newest.is_some_and(|file| file.at <= seconds && seconds - file.at < A_DAY.as_secs()) {
        return Ok(None);
    }
    let name = format!("day-{seconds}.db");
    copy(data, &name)?;
    Ok(Some(name))
}

/// Clears old copies, now that a new one is safe, and saves that one in the second place.
pub fn finish_daily(data: &Path, name: &str) -> Answer<()> {
    after_copy(data, name, "day-", DAILY)
}

/// When this installation's newest copy in the second place was made, in seconds since 1970.
pub fn newest_in_second_place(data: &Path) -> Answer<Option<u64>> {
    let Some(chosen) = second_place(data)? else {
        return Ok(None);
    };
    if !chosen.is_dir() {
        return Err("That folder isn't there.".into());
    }
    Ok(files_in(&folder_in(data, &chosen)?)?
        .first()
        .map(|file| file.at))
}

/// A copy of the data as the older version left it, before an update changes how it is kept.
pub fn before_update(data: &Path, version: usize) -> Answer<()> {
    let seconds = seconds_of(SystemTime::now())?;
    copy(data, &format!("update-{version}-{seconds}.db"))?;
    keep_newest(&folder_for(data), "update-", BEFORE_UPDATE)
}

/// The folder the copies are in, made if it isn't there yet.
pub fn folder(data: &Path) -> Answer<PathBuf> {
    let folder = folder_for(data);
    fs::create_dir_all(&folder).map_err(failed("The backup folder couldn't be made"))?;
    Ok(folder)
}

/// A copy the person asked for.
pub fn now(data: &Path) -> Answer<()> {
    let seconds = seconds_of(SystemTime::now())?;
    copy_to_both(data, &format!("asked-{seconds}.db"), "asked-", ASKED)
}

fn unchanged(e: rusqlite::Error) -> String {
    format!("That copy couldn't be put back, so nothing was changed: {e}.")
}

/// Where a listed copy is, once it is known to be sound and not from a newer app.
fn sound_copy(data: &Path, name: &str) -> Answer<PathBuf> {
    // Only a name from the list, so never a path to some other file.
    if !files_in(&folder_for(data))?.iter().any(|f| f.name == name) {
        return Err("That copy isn't in your list of copies.".into());
    }
    let path = folder_for(data).join(name);
    check(&path).map_err(|_| DAMAGED)?;
    let file = read_only(&path).map_err(unchanged)?;
    match db::version(&file).map_err(unchanged)? {
        // An empty file is a sound database, but not one of ours.
        0 => Err(DAMAGED.into()),
        version if version > db::LATEST => Err(NEWER.into()),
        _ => Ok(path),
    }
}

/// A listed copy, read into memory and brought up to date there. The file itself stays as it is.
fn read_copy(data: &Path, name: &str) -> Answer<Connection> {
    let file = read_only(&sound_copy(data, name)?).map_err(unchanged)?;
    let mut read = Connection::open_in_memory().map_err(unchanged)?;
    pour(&file, &mut read)?;
    db::bring_up_to_date(&mut read).map_err(unchanged)?;
    Ok(read)
}

/// Replaces everything in one database with the pages of another, as one change.
fn pour(from: &Connection, into: &mut Connection) -> Answer<()> {
    let step = Pages::new(from, into)
        .and_then(|pages| pages.step(-1))
        .map_err(unchanged)?;
    match step {
        StepResult::Done => Ok(()),
        _ => Err("Your data is busy, so nothing was changed. Try again in a moment.".into()),
    }
}

/// Invoice and estimate numbers may be printed already, and the second place is about this computer now.
fn keep_what_must_not_go_back(here: &Connection, earlier: &Connection) -> Answer<()> {
    let (next_invoice, next_estimate, second_folder): (i64, i64, String) = here
        .query_row(
            "select next_invoice, next_estimate, second_folder from business",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(unchanged)?;
    earlier
        .execute(
            "update business set next_invoice = max(next_invoice, ?1),
             next_estimate = max(next_estimate, ?2), second_folder = ?3",
            (next_invoice, next_estimate, second_folder),
        )
        .map_err(unchanged)?;
    Ok(())
}

/// Takes a name no copy has yet, so that going back twice in one second keeps both.
fn copy_before_restore(data: &Path) -> Answer<()> {
    let named = |seconds: u64| format!("restore-{seconds}.db");
    let mut seconds = seconds_of(SystemTime::now())?;
    while folder_for(data).join(named(seconds)).exists() {
        seconds += 1;
    }
    copy(data, &named(seconds))
}

/// Puts the data back as it was in a copy, after copying what is there now.
pub fn restore(db: &Db, data: &Path, name: &str) -> Answer<()> {
    let earlier = read_copy(data, name)?;
    // Held to the end, so nothing is saved that the copy of what is here would miss.
    let mut here = db.hold();
    if !here.is_autocommit() {
        return Err("Something is still being saved. Try again in a moment.".into());
    }
    keep_what_must_not_go_back(&here, &earlier)?;
    copy_before_restore(data)?;
    pour(&earlier, &mut here)?;
    // The data is back by now, so an old copy that won't go mustn't say it isn't.
    if let Err(problem) = keep_newest(&folder_for(data), "restore-", BEFORE_RESTORE) {
        eprintln!("{problem}");
    }
    Ok(())
}

/// Puts a copy in the place of data that won't open. That data is moved aside, never deleted.
pub fn put_in_place(data: &Path, name: &str) -> Answer<()> {
    let copy = sound_copy(data, name)?;
    let aside = aside_from(data)?;
    let ready = data.with_extension("db.tmp");
    let unmoved = failed("That copy couldn't be put in place, so your data is as it was");
    fs::copy(&copy, &ready)
        .and_then(|_| fs::File::options().write(true).open(&ready)?.sync_all())
        .map_err(&unmoved)?;
    fs::create_dir(&aside).map_err(&unmoved)?;
    // What SQLite keeps beside the data goes first: left behind, it would spoil the copy.
    for end in ["db-wal", "db-shm", "db"] {
        let from = data.with_extension(end);
        match fs::rename(&from, aside.join(from.file_name().unwrap_or_default())) {
            Err(e) if e.kind() != ErrorKind::NotFound => return Err(unmoved(e)),
            _ => {}
        }
    }
    fs::rename(&ready, data).map_err(unmoved)
}

/// A folder beside the data that isn't there yet, named as `docs/restore.md` names it.
fn aside_from(data: &Path) -> Answer<PathBuf> {
    (1..1000)
        .map(|n| match n {
            1 => data.with_file_name("not opening"),
            _ => data.with_file_name(format!("not opening {n}")),
        })
        .find(|folder| !folder.exists())
        .ok_or_else(|| "There are too many folders called \"not opening\" beside your data.".into())
}

/// The folders with data that wouldn't open and was moved aside.
fn set_aside(data: &Path) -> Vec<PathBuf> {
    let beside = data.parent().and_then(|folder| fs::read_dir(folder).ok());
    beside
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .map(|entry| entry.path())
        .filter(|path| {
            path.file_name()
                .is_some_and(|name| name.to_string_lossy().starts_with("not opening"))
        })
        .collect()
}

/// Removes the data that was moved aside, and the folder if nothing else is in it.
fn remove_set_aside(aside: &Path, data: &Path) -> std::io::Result<()> {
    for end in ["db-wal", "db-shm", "db"] {
        let name = data.with_extension(end);
        match fs::remove_file(aside.join(name.file_name().unwrap_or_default())) {
            Err(e) if e.kind() != ErrorKind::NotFound => return Err(e),
            _ => {}
        }
    }
    let _ = fs::remove_dir(aside);
    Ok(())
}

/// Whether the app gave a file this name: a kind and then numbers, as in `update-5-1760000000.db`, and
/// `.tmp` after it while it is half-made.
fn is_a_copy(name: &str) -> bool {
    let whole = name.strip_suffix(".tmp").unwrap_or(name);
    let Some((kind, numbers)) = whole.strip_suffix(".db").and_then(|n| n.split_once('-')) else {
        return false;
    };
    ["day", "asked", "restore", "update"].contains(&kind)
        && numbers
            .split('-')
            .all(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
}

/// Removes every copy in a folder, whole or half-made, then the folder if nothing else is in it. A copy
/// may be finishing at this moment, so it looks again until there is none.
fn remove_copies(folder: &Path) -> std::io::Result<()> {
    const LOOKS: usize = 5;
    if !folder.exists() {
        return Ok(());
    }
    for _ in 0..LOOKS {
        let mut left = false;
        for file in fs::read_dir(folder)? {
            let file = file?;
            let name = file.file_name().to_string_lossy().into_owned();
            if !is_a_copy(&name) {
                continue;
            }
            left = true;
            match fs::remove_file(file.path()) {
                Err(e) if e.kind() != ErrorKind::NotFound => return Err(e),
                _ => {}
            }
        }
        if !left {
            // Something of the person's own may be in it. Then it stays.
            let _ = fs::remove_dir(folder);
            return Ok(());
        }
    }
    Err(std::io::Error::other("new copies kept coming"))
}

/// Empties the open data file, and the file beside it that holds what was saved last.
fn empty(here: &mut Connection) -> Answer<()> {
    let mut fresh = Connection::open_in_memory().map_err(not_erased)?;
    db::bring_up_to_date(&mut fresh).map_err(not_erased)?;
    pour(&fresh, here)
        .map_err(|_| "Your data is busy, so it is still here. Try again in a moment.".to_owned())
}

fn not_erased(e: rusqlite::Error) -> String {
    format!("Your data is still here: {e}.")
}

/// What was erased may still stand in the file beside the data until this is done.
fn clear_last_saves(here: &Connection) -> Result<(), String> {
    let busy: i64 = here
        .query_row("pragma wal_checkpoint(truncate)", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if busy == 0 {
        Ok(())
    } else {
        Err("the file is in use".into())
    }
}

/// Erases the data and this computer's copies, and its copies in the second place when asked. An error
/// means the data is all still here. What comes back is what couldn't be removed after the data was gone.
pub fn erase(db: &Db, data: &Path, second_too: bool) -> Answer<Option<String>> {
    let second = if second_too {
        second_place(data)?
    } else {
        None
    };
    let mut here = db.hold();
    if !here.is_autocommit() {
        return Err("Something is still being saved. Try again in a moment.".into());
    }
    // First, because where it is is written in the data.
    if let Some(chosen) = &second {
        let own = folder_in(data, chosen)?;
        let missing = (!chosen.is_dir()).then(|| std::io::Error::other("the folder isn't there"));
        missing
            .map_or_else(|| remove_copies(&own), Err)
            .map_err(|e| {
                format!(
                    "The copies in {} couldn't all be removed, so your data is still here: {e}.",
                    chosen.display()
                )
            })?;
    }
    empty(&mut here)?;
    let mut left = Vec::new();
    if let Err(e) = clear_last_saves(&here) {
        left.push(format!(
            "Traces of it may be in {} until you close Trackitari: {e}.",
            data.display()
        ));
    }
    let copies = folder_for(data);
    if let Err(e) = remove_copies(&copies) {
        left.push(format!(
            "Some copies are still in {}: {e}. Delete them yourself.",
            copies.display()
        ));
    } else if files_in(&copies).is_ok_and(|files| !files.is_empty()) {
        left.push(format!(
            "There are files in {} that Trackitari didn't make, so they are still there.",
            copies.display()
        ));
    }
    // Before each installation had a folder of its own, copies went here.
    let older = second.map(|chosen| chosen.join("Trackitari"));
    for place in older
        .iter()
        .flat_map(|all| [all.clone(), all.join(computer())])
    {
        if files_in(&place).is_ok_and(|files| files.iter().any(|file| is_a_copy(&file.name))) {
            left.push(format!(
                "Copies from an older version are still in {}. They may be from another computer, so look before you delete them.",
                place.display()
            ));
        }
    }
    for aside in set_aside(data) {
        if let Err(e) = remove_set_aside(&aside, data) {
            left.push(format!(
                "Data that wouldn't open is still in {}: {e}. Delete it yourself.",
                aside.display()
            ));
        }
    }
    Ok((!left.is_empty()).then(|| left.join(" ")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    /// The whole daily copy, one part after the other. Says whether one was made.
    fn daily(data: &Path, now: SystemTime) -> Answer<bool> {
        let Some(name) = super::daily(data, now)? else {
            return Ok(false);
        };
        finish_daily(data, &name)?;
        Ok(true)
    }

    fn data_with(folder: &Path, word: &str) -> PathBuf {
        let path = folder.join("trackitari.db");
        let db = Connection::open(&path).unwrap();
        db.pragma_update(None, "journal_mode", "wal").unwrap();
        db.execute_batch(
            "create table if not exists t (word text);
             create table business (second_folder text not null);
             insert into business values ('');",
        )
        .unwrap();
        db.execute("insert into t values (?)", [word]).unwrap();
        path
    }

    #[test]
    fn a_copy_holds_what_was_saved_and_is_made_once_a_day() {
        let folder = tempfile::tempdir().unwrap();
        let data = data_with(folder.path(), "kept");
        let open = Connection::open(&data).unwrap();
        open.execute("insert into t values ('still open')", [])
            .unwrap();
        assert!(daily(&data, SystemTime::now()).unwrap());
        assert!(!daily(&data, SystemTime::now()).unwrap());
        assert!(daily(&data, SystemTime::now() + A_DAY + A_DAY).unwrap());
        let all = list(&data).unwrap();
        assert_eq!(all.len(), 2);
        let copied = Connection::open(folder_for(&data).join(&all[0].name)).unwrap();
        let words: i64 = copied
            .query_row("select count(*) from t", [], |r| r.get(0))
            .unwrap();
        assert_eq!(words, 2);
    }

    #[test]
    fn only_the_newest_are_kept_and_each_kind_by_itself() {
        let folder = tempfile::tempdir().unwrap();
        let data = data_with(folder.path(), "kept");
        before_update(&data, 1).unwrap();
        for n in 0..DAILY + 3 {
            copy(&data, &format!("day-{n:04}.db")).unwrap();
        }
        keep_newest(&folder_for(&data), "day-", DAILY).unwrap();
        let all = list(&data).unwrap();
        assert_eq!(
            all.iter().filter(|b| b.name.starts_with("day-")).count(),
            DAILY
        );
        assert_eq!(
            all.iter().filter(|b| b.name.starts_with("update-")).count(),
            1
        );
    }

    #[test]
    fn a_copy_cut_off_long_ago_is_cleared_but_not_one_being_made() {
        let folder = tempfile::tempdir().unwrap();
        let data = data_with(folder.path(), "kept");
        let copies = super::folder(&data).unwrap();
        let two_hours_ago = SystemTime::now() - AN_HOUR - AN_HOUR;
        for (name, at) in [
            ("day-1.db.tmp", two_hours_ago),
            ("day-2.db.tmp", SystemTime::now()),
            ("notes.tmp", two_hours_ago),
        ] {
            let file = fs::File::create(copies.join(name)).unwrap();
            file.set_modified(at).unwrap();
        }
        assert!(daily(&data, SystemTime::now()).unwrap());
        assert!(!copies.join("day-1.db.tmp").exists());
        assert!(copies.join("day-2.db.tmp").exists());
        assert!(copies.join("notes.tmp").exists());
    }

    #[test]
    fn an_old_copy_that_will_not_go_does_not_keep_the_new_one_from_the_second_place() {
        let folder = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        choose_second(&db, second.path());
        // Folders with a copy's name, which can't be removed as a file can.
        for n in 0..DAILY {
            fs::create_dir_all(folder_for(&data).join(format!("day-{n:04}.db"))).unwrap();
        }
        let said = daily(&data, SystemTime::now() + A_DAY + A_DAY).unwrap_err();
        assert!(said.contains("old backup"), "{said}");
        assert_eq!(
            names_in(&folder_in(&data, second.path()).unwrap(), "day-").len(),
            1
        );
    }

    #[test]
    fn a_damaged_copy_is_noticed() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("bad.db");
        fs::write(&path, b"not a database, only some words in a file").unwrap();
        assert!(check(&path).is_err());
    }

    fn run(db: &Db, sql: &str) -> Vec<Vec<Value>> {
        db.run(&serde_json::from_value(json!({ "sql": sql })).unwrap())
            .unwrap()
    }

    fn business(folder: &Path) -> (PathBuf, Db) {
        let data = folder.join("trackitari.db");
        let db = Db::open(&data).unwrap();
        run(
            &db,
            "insert into clients (id, name, created_at) values ('c', 'Harbor', 'now')",
        );
        run(
            &db,
            "insert into projects (id, client_id, name, created_at) values ('p', 'c', 'Site', 'now')",
        );
        run(
            &db,
            "insert into time_entries (id, project_id, work_date, minutes, created_at) values ('t', 'p', '2026-12-09', 50, 'now')",
        );
        (data, db)
    }

    /// Every row of every table.
    fn everything(db: &Db) -> Vec<(String, Vec<Vec<Value>>)> {
        run(
            db,
            "select name from sqlite_schema where type = 'table' order by name",
        )
        .into_iter()
        .map(|row| {
            let table = row[0].as_str().unwrap().to_owned();
            let rows = run(db, &format!("select * from {table} order by 1"));
            (table, rows)
        })
        .collect()
    }

    fn names_in(folder: &Path, kind: &str) -> Vec<String> {
        let all = files_in(folder).unwrap().into_iter().map(|f| f.name);
        all.filter(|name| name.starts_with(kind)).collect()
    }

    fn only(data: &Path, kind: &str) -> String {
        let mut names = names_in(&folder_for(data), kind);
        assert_eq!(names.len(), 1, "{names:?}");
        names.remove(0)
    }

    fn choose_second(db: &Db, folder: &Path) {
        let path = folder.display().to_string().replace('\'', "''");
        run(db, &format!("update business set second_folder = '{path}'"));
    }

    #[test]
    fn each_copy_is_also_saved_whole_in_the_second_place() {
        let folder = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        choose_second(&db, second.path());
        assert!(daily(&data, SystemTime::now()).unwrap());
        now(&data).unwrap();
        let there = folder_in(&data, second.path()).unwrap();
        for kind in ["day-", "asked-"] {
            let name = only(&data, kind);
            assert_eq!(names_in(&there, kind), vec![name.clone()]);
            check(&there.join(&name)).unwrap();
            assert_eq!(count(&there.join(&name), "time_entries"), Some(1));
        }
        assert_eq!(fs::read_dir(&there).unwrap().count(), 2);
    }

    #[test]
    fn the_second_place_keeps_as_many_as_this_computer() {
        let folder = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        choose_second(&db, second.path());
        let there = folder_in(&data, second.path()).unwrap();
        fs::create_dir_all(&there).unwrap();
        for n in 0..DAILY {
            fs::write(there.join(format!("day-{n:04}.db")), b"").unwrap();
        }
        for n in 0..ASKED {
            fs::write(there.join(format!("asked-{n:04}.db")), b"").unwrap();
        }
        daily(&data, SystemTime::now()).unwrap();
        now(&data).unwrap();
        assert_eq!(names_in(&there, "day-").len(), DAILY);
        assert_eq!(names_in(&there, "asked-").len(), ASKED);
    }

    #[test]
    fn two_computers_with_one_second_place_leave_each_other_and_older_copies_alone() {
        let folder = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        choose_second(&db, second.path());
        let shared = second.path().join("Trackitari");
        let other = shared.join("another-computer");
        fs::create_dir_all(&other).unwrap();
        for n in 0..DAILY + 2 {
            fs::write(shared.join(format!("day-{n:04}.db")), b"").unwrap();
            fs::write(other.join(format!("day-{n:04}.db")), b"").unwrap();
        }
        assert!(daily(&data, SystemTime::now()).unwrap());
        assert_eq!(names_in(&shared, "day-").len(), DAILY + 2);
        assert_eq!(names_in(&other, "day-").len(), DAILY + 2);
        assert_eq!(
            names_in(&folder_in(&data, second.path()).unwrap(), "day-").len(),
            1
        );
    }

    #[test]
    fn two_installations_on_computers_of_one_name_keep_their_copies_apart() {
        let second = tempfile::tempdir().unwrap();
        let (one, two) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let (here, db) = business(one.path());
        choose_second(&db, second.path());
        now(&here).unwrap();
        // The same data, carried to another computer.
        let there = two.path().join("trackitari.db");
        fs::copy(folder_for(&here).join(only(&here, "asked-")), &there).unwrap();
        drop(Db::open(&there).unwrap());
        now(&there).unwrap();
        let (mine, other) = (
            folder_in(&here, second.path()).unwrap(),
            folder_in(&there, second.path()).unwrap(),
        );
        assert_ne!(mine, other);
        assert_eq!(names_in(&mine, "asked-").len(), 1);
        assert_eq!(names_in(&other, "asked-").len(), 1);
        // It is the same folder every time.
        assert_eq!(folder_in(&here, second.path()).unwrap(), mine);
    }

    #[test]
    fn data_that_will_not_open_makes_way_for_a_copy_and_is_kept() {
        let folder = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        let then = everything(&db);
        now(&data).unwrap();
        drop(db);
        fs::write(&data, "broken").unwrap();
        assert!(Db::open(&data).is_err());
        for end in ["db-wal", "db-shm"] {
            fs::write(data.with_extension(end), "broken").unwrap();
        }
        put_in_place(&data, &only(&data, "asked-")).unwrap();
        assert_eq!(everything(&Db::open(&data).unwrap()), then);
        for end in ["trackitari.db", "trackitari.db-wal", "trackitari.db-shm"] {
            let kept = folder.path().join("not opening").join(end);
            assert_eq!(fs::read(kept).unwrap(), b"broken", "{end}");
        }
        assert!(put_in_place(&data, "../trackitari.db").is_err());
    }

    #[test]
    fn a_damaged_copy_never_takes_the_place_of_the_data() {
        let folder = tempfile::tempdir().unwrap();
        let (data, _db) = business(folder.path());
        fs::create_dir_all(folder_for(&data)).unwrap();
        fs::write(folder_for(&data).join("day-1.db"), b"only some words").unwrap();
        let before = fs::read(&data).unwrap();
        assert_eq!(put_in_place(&data, "day-1.db"), Err(DAMAGED.to_owned()));
        assert_eq!(fs::read(&data).unwrap(), before);
        assert!(!folder.path().join("not opening").exists());
    }

    #[test]
    fn the_newest_copy_in_the_second_place_is_this_computers_own() {
        let folder = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        assert_eq!(newest_in_second_place(&data), Ok(None));
        choose_second(&db, second.path());
        let shared = second.path().join("Trackitari");
        fs::create_dir_all(&shared).unwrap();
        fs::write(shared.join("day-1.db"), b"").unwrap();
        assert_eq!(newest_in_second_place(&data), Ok(None));
        let before = seconds_of(SystemTime::now()).unwrap();
        now(&data).unwrap();
        assert!(newest_in_second_place(&data).unwrap().unwrap() + 1 >= before);
        choose_second(&db, &folder.path().join("unplugged drive"));
        assert!(newest_in_second_place(&data).is_err());
    }

    #[test]
    fn todays_copy_is_on_this_computer_before_the_second_place_is_asked() {
        let folder = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        choose_second(&db, &folder.path().join("unplugged drive"));
        let name = super::daily(&data, SystemTime::now()).unwrap().unwrap();
        check(&folder_for(&data).join(&name)).unwrap();
        assert!(finish_daily(&data, &name).is_err());
    }

    #[test]
    fn a_second_place_that_is_away_is_named_and_the_copy_here_still_counts() {
        let folder = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        let away = folder.path().join("unplugged drive");
        choose_second(&db, &away);
        for said in [
            daily(&data, SystemTime::now()).unwrap_err(),
            now(&data).unwrap_err(),
        ] {
            assert!(said.contains(&away.display().to_string()), "{said}");
            assert!(said.ends_with('.'), "{said}");
        }
        assert!(!away.exists());
        check(&folder_for(&data).join(only(&data, "day-"))).unwrap();
        check(&folder_for(&data).join(only(&data, "asked-"))).unwrap();
        assert!(!daily(&data, SystemTime::now()).unwrap());
    }

    #[test]
    fn going_back_brings_every_row_back_and_keeps_what_was_there() {
        let folder = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        let then = everything(&db);
        now(&data).unwrap();
        run(&db, "update clients set name = 'Renamed'");
        run(&db, "delete from time_entries");
        let later = everything(&db);
        restore(&db, &data, &only(&data, "asked-")).unwrap();
        assert_eq!(everything(&db), then);
        assert_eq!(run(&db, "pragma journal_mode"), vec![vec![json!("wal")]]);
        let before_going_back = only(&data, "restore-");

        // The same open file goes on, and what it saves is on the disk.
        run(&db, "update clients set name = 'Saved after'");
        let reopened = Db::open(&data).unwrap();
        assert_eq!(
            run(&reopened, "select name from clients"),
            vec![vec![json!("Saved after")]]
        );

        restore(&db, &data, &before_going_back).unwrap();
        assert_eq!(everything(&db), later);
    }

    #[test]
    fn a_receipt_is_in_every_copy_and_comes_back_byte_for_byte() {
        let folder = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        run(
            &db,
            "insert into expenses (id, spent_on, description, category, amount_cents, created_at)
             values ('e', '2026-12-04', 'Paper', 'supplies', 3800, 'now')",
        );
        // Every byte there is, as the screens send them: written as text, because the way here is JSON.
        let bytes: String = (0..=255).map(|byte| format!("{byte:02X}")).collect();
        let keep = json!({
            "sql": "insert into files (id, expense_id, name, content, created_at) values ('f', 'e', 'Paper.pdf', unhex(?), 'now')",
            "params": [bytes],
        });
        db.run(&serde_json::from_value(keep).unwrap()).unwrap();
        now(&data).unwrap();
        run(&db, "delete from expenses");
        assert_eq!(run(&db, "select count(*) from files"), vec![vec![json!(0)]]);
        restore(&db, &data, &only(&data, "asked-")).unwrap();
        assert_eq!(
            run(&db, "select hex(content), length(content) from files"),
            vec![vec![json!(bytes), json!(256)]]
        );
    }

    #[test]
    fn a_copy_from_an_older_version_is_brought_up_to_date() {
        let folder = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        fs::create_dir_all(folder_for(&data)).unwrap();
        let old = Connection::open(folder_for(&data).join("update-1-5.db")).unwrap();
        old.execute_batch(include_str!("../../migrations/0001_base.sql"))
            .unwrap();
        old.execute_batch(
            "insert into clients (id, name, created_at) values ('o', 'Old', 'now');
             pragma user_version = 1;",
        )
        .unwrap();
        drop(old);
        restore(&db, &data, "update-1-5.db").unwrap();
        assert_eq!(
            run(&db, "select name from clients"),
            vec![vec![json!("Old")]]
        );
        assert_eq!(
            run(&db, "pragma user_version"),
            vec![vec![json!(db::LATEST)]]
        );
        assert_eq!(
            run(&db, "select next_invoice from business"),
            vec![vec![json!(1001)]]
        );
    }

    #[test]
    fn going_back_never_lowers_a_number_or_moves_the_second_place() {
        let folder = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        let kept = "select next_invoice, next_estimate, second_folder from business";
        run(&db, "update business set second_folder = '/then'");
        copy(&data, "asked-1.db").unwrap();
        run(
            &db,
            "update business set next_invoice = 1007, next_estimate = 107, second_folder = '/now'",
        );
        restore(&db, &data, "asked-1.db").unwrap();
        assert_eq!(
            run(&db, kept),
            vec![vec![json!(1007), json!(107), json!("/now")]]
        );

        // A copy with the higher number keeps its own.
        run(&db, "update business set next_invoice = 2000");
        copy(&data, "asked-2.db").unwrap();
        run(
            &db,
            "update business set next_invoice = 1500, second_folder = ''",
        );
        restore(&db, &data, "asked-2.db").unwrap();
        assert_eq!(
            run(&db, kept),
            vec![vec![json!(2000), json!(107), json!("")]]
        );
    }

    #[test]
    fn a_copy_that_cannot_be_trusted_is_refused_and_nothing_changes() {
        let folder = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        let copies = folder_for(&data);
        copy(&data, "asked-1.db").unwrap();
        let whole = fs::read(copies.join("asked-1.db")).unwrap();
        fs::write(copies.join("cut.db"), &whole[..whole.len() / 2]).unwrap();
        fs::write(copies.join("empty.db"), b"").unwrap();
        fs::write(copies.join("words.db"), b"only some words in a file").unwrap();
        fs::write(copies.join("newer.db"), &whole).unwrap();
        Connection::open(copies.join("newer.db"))
            .unwrap()
            .pragma_update(None, "user_version", 99)
            .unwrap();
        let path = copies.join("asked-1.db").display().to_string();
        run(&db, "update clients set name = 'As it was'");
        let before = everything(&db);
        let unlisted = "That copy isn't in your list of copies.";
        for (name, said) in [
            ("day-404.db", unlisted),
            ("../trackitari.db", unlisted),
            (path.as_str(), unlisted),
            ("cut.db", DAMAGED),
            ("empty.db", DAMAGED),
            ("words.db", DAMAGED),
            ("newer.db", NEWER),
        ] {
            assert_eq!(restore(&db, &data, name), Err(said.to_owned()), "{name}");
        }
        assert_eq!(everything(&db), before);
        assert!(names_in(&copies, "restore-").is_empty());
    }

    #[test]
    fn nothing_changes_while_something_is_half_saved() {
        let folder = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        copy(&data, "asked-1.db").unwrap();
        run(&db, "begin immediate");
        run(&db, "update clients set name = 'Half'");
        assert!(restore(&db, &data, "asked-1.db").is_err());
        run(&db, "commit");
        assert_eq!(
            run(&db, "select name from clients"),
            vec![vec![json!("Half")]]
        );
    }

    #[test]
    fn the_five_newest_from_going_back_and_the_ten_newest_asked_for_are_kept() {
        let folder = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        let copies = folder_for(&data);
        for n in 0..ASKED + 2 {
            copy(&data, &format!("asked-{n:04}.db")).unwrap();
        }
        now(&data).unwrap();
        assert_eq!(names_in(&copies, "asked-").len(), ASKED);
        assert!(!copies.join("asked-0000.db").exists());

        for n in 0..BEFORE_RESTORE {
            copy(&data, &format!("restore-{n:04}.db")).unwrap();
        }
        // The one gone back to is the oldest, and is still read before it makes way.
        restore(&db, &data, "restore-0000.db").unwrap();
        restore(&db, &data, "asked-0011.db").unwrap();
        assert_eq!(names_in(&copies, "restore-").len(), BEFORE_RESTORE);
        assert!(!copies.join("restore-0000.db").exists());
        assert!(!copies.join("restore-0001.db").exists());
    }

    fn erased(db: &Db, data: &Path, second_too: bool) -> Option<String> {
        erase(db, data, second_too).unwrap()
    }

    #[test]
    fn erasing_leaves_a_new_data_file_and_no_copy_or_trace() {
        let folder = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        now(&data).unwrap();
        fs::write(folder_for(&data).join("day-1.db.tmp"), "half").unwrap();
        let (aside, mine) = (
            folder.path().join("not opening"),
            folder.path().join("not opening 2"),
        );
        for path in [&aside, &mine] {
            fs::create_dir(path).unwrap();
            fs::write(path.join(data.file_name().unwrap()), "broken").unwrap();
        }
        fs::write(mine.join("mine.txt"), "mine").unwrap();
        assert_eq!(erased(&db, &data, false), None);
        assert!(!aside.exists());
        assert_eq!(fs::read_dir(&mine).unwrap().count(), 1);
        assert_eq!(
            run(
                &db,
                "select (select count(*) from clients), started from business"
            ),
            vec![vec![json!(0), json!(0)]]
        );
        assert!(list(&data).unwrap().is_empty());
        assert!(!folder_for(&data).exists());
        for file in fs::read_dir(folder.path()).unwrap() {
            let path = file.unwrap().path();
            if path == mine {
                continue;
            }
            let bytes = fs::read(path).unwrap();
            assert!(!String::from_utf8_lossy(&bytes).contains("Harbor"));
        }
        // It is a working data file: it saves, is copied, and opens again.
        run(&db, "update business set name = 'Anew'");
        assert!(daily(&data, SystemTime::now()).unwrap());
        drop(db);
        let db = Db::open(&data).unwrap();
        assert_eq!(
            run(&db, "select name from business"),
            vec![vec![json!("Anew")]]
        );
    }

    #[test]
    fn erasing_takes_this_computers_copies_from_the_second_place_only_when_asked() {
        let folder = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        choose_second(&db, second.path());
        now(&data).unwrap();
        let other = second.path().join("Trackitari").join("Another");
        fs::create_dir_all(&other).unwrap();
        fs::write(other.join("day-1.db"), "theirs").unwrap();
        fs::write(
            folder_in(&data, second.path()).unwrap().join("mine.txt"),
            "mine",
        )
        .unwrap();
        assert_eq!(erased(&db, &data, false), None);
        assert_eq!(
            names_in(&folder_in(&data, second.path()).unwrap(), "asked-").len(),
            1
        );

        choose_second(&db, second.path());
        assert_eq!(erased(&db, &data, true), None);
        assert!(names_in(&folder_in(&data, second.path()).unwrap(), "asked-").is_empty());
        assert!(
            folder_in(&data, second.path())
                .unwrap()
                .join("mine.txt")
                .exists()
        );
        assert!(other.join("day-1.db").exists());
    }

    #[test]
    fn nothing_is_erased_while_the_second_place_cannot_be_cleared_or_a_change_is_half_done() {
        let folder = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        now(&data).unwrap();
        choose_second(&db, &folder.path().join("gone"));
        let said = erase(&db, &data, true).unwrap_err();
        assert!(said.contains("your data is still here"), "{said}");
        run(&db, "begin immediate");
        assert!(
            erase(&db, &data, false)
                .unwrap_err()
                .contains("still being saved")
        );
        run(&db, "rollback");
        assert_eq!(
            run(&db, "select count(*) from clients"),
            vec![vec![json!(1)]]
        );
        assert_eq!(list(&data).unwrap().len(), 1);
    }

    #[test]
    fn erasing_says_which_copies_are_left() {
        let folder = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        // A folder with a copy's name, which can't be removed as a file can.
        fs::create_dir_all(folder_for(&data).join("day-1.db")).unwrap();
        let said = erased(&db, &data, false).unwrap();
        assert!(said.starts_with("Some copies are still in"), "{said}");
        assert_eq!(
            run(&db, "select count(*) from clients"),
            vec![vec![json!(0)]]
        );
    }

    #[test]
    fn erasing_leaves_files_it_did_not_make_and_says_so() {
        let folder = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        choose_second(&db, second.path());
        now(&data).unwrap();
        before_update(&data, 5).unwrap();
        let (here, there) = (folder_for(&data), folder_in(&data, second.path()).unwrap());
        for place in [&here, &there] {
            fs::write(place.join("recipes.db"), "mine").unwrap();
            fs::write(place.join("day-trip 2026.db"), "mine").unwrap();
        }
        let said = erased(&db, &data, true).unwrap();
        assert!(said.contains("Trackitari didn't make"), "{said}");
        for place in [&here, &there] {
            assert!(place.join("recipes.db").exists());
            assert!(place.join("day-trip 2026.db").exists());
            assert_eq!(fs::read_dir(place).unwrap().count(), 2);
        }
    }

    #[test]
    fn erasing_says_when_copies_of_an_older_version_are_still_in_the_second_place() {
        let folder = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let (data, db) = business(folder.path());
        choose_second(&db, second.path());
        now(&data).unwrap();
        let old = second.path().join("Trackitari").join("day-1760000000.db");
        fs::write(&old, "from before each computer had its own folder").unwrap();
        let said = erased(&db, &data, true).unwrap();
        assert!(said.contains("older version"), "{said}");
        assert!(old.exists());
    }
}
