//! Copies of the data file, made while the app runs. Each is a whole database that opens by itself.

use crate::db::Db;
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// How many daily copies are kept, and how many made before an update.
const DAILY: usize = 30;
const BEFORE_UPDATE: usize = 5;
const A_DAY: Duration = Duration::from_secs(24 * 60 * 60);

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
    move |e| format!("{what}: {e}")
}

/// Opens a copy and asks SQLite whether every page and link in it is sound.
fn check(copy: &Path) -> Answer<()> {
    let db = Connection::open_with_flags(copy, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| e.to_string())?;
    let said: String = db
        .pragma_query_value(None, "integrity_check", |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if said == "ok" { Ok(()) } else { Err(said) }
}

/// Copies the data as it was last saved. The copy gets its name only once it is whole, checked and
/// on the disk.
fn copy(data: &Path, name: &str) -> Answer<()> {
    let folder = folder_for(data);
    fs::create_dir_all(&folder).map_err(failed("The backup folder couldn't be made"))?;
    let half = folder.join("unfinished.tmp");
    let _ = fs::remove_file(&half);
    let db = Connection::open(data).map_err(|e| e.to_string())?;
    db.busy_timeout(Duration::from_secs(10))
        .map_err(|e| e.to_string())?;
    db.execute("vacuum into ?", [half.to_string_lossy()])
        .map_err(|e| format!("The backup didn't finish: {e}"))?;
    check(&half).map_err(|e| format!("The backup came out damaged: {e}"))?;
    fs::File::options()
        .write(true)
        .open(&half)
        .and_then(|f| f.sync_all())
        .and_then(|()| fs::rename(&half, folder.join(name)))
        .map_err(failed("The backup didn't save"))
}

fn count(copy: &Path, table: &str) -> Option<u64> {
    let db = Connection::open_with_flags(copy, OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    db.query_row(&format!("select count(*) from {table}"), [], |r| r.get(0))
        .ok()
}

/// Every copy, the newest first.
pub fn list(data: &Path) -> Answer<Vec<Backup>> {
    let folder = folder_for(data);
    if !folder.exists() {
        return Ok(Vec::new());
    }
    let mut found = Vec::new();
    for file in fs::read_dir(folder).map_err(failed("Your backups couldn't be read"))? {
        let file = file.map_err(failed("Your backups couldn't be read"))?;
        let name = file.file_name().to_string_lossy().into_owned();
        if !name.ends_with(".db") {
            continue;
        }
        let about = file
            .metadata()
            .map_err(failed("Your backups couldn't be read"))?;
        let at = about
            .modified()
            .ok()
            .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_secs());
        let count = |table| count(&file.path(), table);
        found.push(Backup {
            why: name.split('-').next().unwrap_or_default().to_owned(),
            bytes: about.len(),
            at,
            entries: count("time_entries"),
            clients: count("clients"),
            name,
        });
    }
    found.sort_by(|a, b| (b.at, &b.name).cmp(&(a.at, &a.name)));
    Ok(found)
}

fn keep_newest(data: &Path, kind: &str, most: usize) -> Answer<()> {
    let old = list(data)?
        .into_iter()
        .filter(|b| b.name.starts_with(kind))
        .skip(most);
    for backup in old {
        fs::remove_file(folder_for(data).join(backup.name))
            .map_err(failed("An old backup couldn't be cleared"))?;
    }
    Ok(())
}

/// Makes today's copy, unless one was made in the last day. Old ones go only after a new one is safe.
pub fn daily(data: &Path, now: SystemTime) -> Answer<bool> {
    let seconds = now
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs();
    let newest = list(data)?.into_iter().find(|b| b.name.starts_with("day-"));
    // A clock that was set back must not stop the copies, so only a recent past counts.
    if newest.is_some_and(|b| b.at <= seconds && seconds - b.at < A_DAY.as_secs()) {
        return Ok(false);
    }
    copy(data, &format!("day-{seconds}.db"))?;
    keep_newest(data, "day-", DAILY)?;
    Ok(true)
}

/// A copy of the data as the older version left it, before an update changes how it is kept.
pub fn before_update(data: &Path, version: usize) -> Answer<()> {
    let seconds = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs();
    copy(data, &format!("update-{version}-{seconds}.db"))?;
    keep_newest(data, "update-", BEFORE_UPDATE)
}

/// The folder the copies are in, made if it isn't there yet.
pub fn folder(data: &Path) -> Answer<PathBuf> {
    let folder = folder_for(data);
    fs::create_dir_all(&folder).map_err(failed("The backup folder couldn't be made"))?;
    Ok(folder)
}

/// A copy the person asked for.
pub fn now(data: &Path) -> Answer<()> {
    let seconds = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs();
    copy(data, &format!("asked-{seconds}.db"))
}

pub fn restore(_db: &Db, _data: &Path, name: &str) -> Answer<()> {
    Err(format!("{name} can't be put back yet."))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn data_with(folder: &Path, word: &str) -> PathBuf {
        let path = folder.join("trackitari.db");
        let db = Connection::open(&path).unwrap();
        db.pragma_update(None, "journal_mode", "wal").unwrap();
        db.execute_batch("create table if not exists t (word text)")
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
        keep_newest(&data, "day-", DAILY).unwrap();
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
    fn a_damaged_copy_is_noticed() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("bad.db");
        fs::write(&path, b"not a database, only some words in a file").unwrap();
        assert!(check(&path).is_err());
    }
}
