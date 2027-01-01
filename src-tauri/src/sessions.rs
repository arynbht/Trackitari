//! Claude Code sessions: when each ran and in which folder. Never what was said in one.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs::{self, DirEntry, File};
use std::io::{self, BufRead, BufReader, ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// A folder gets one mark in each of these stretches of the clock.
const STRETCH_SECONDS: u64 = 5 * 60;

const LONGEST_LINE: usize = 50 * 1000 * 1000;

#[derive(Serialize, Debug, PartialEq)]
pub struct Mark {
    pub folder: PathBuf,
    /// Seconds since 1970.
    pub at: u64,
}

/// All that is taken from a line. The rest of it is passed over unread.
#[derive(Deserialize)]
struct Line {
    timestamp: String,
    cwd: PathBuf,
}

/// The first time seen for each stretch and folder.
type Marks = BTreeMap<(u64, PathBuf), u64>;

/// Where Claude Code keeps its sessions.
pub fn folder(home: &Path) -> PathBuf {
    home.join(".claude").join("projects")
}

/// When Claude Code was at work since then, the oldest first. A session may have begun long before.
pub fn read(sessions: &Path, since: u64) -> Result<Vec<Mark>, String> {
    let mut marks = Marks::new();
    for file in changed_files(sessions, UNIX_EPOCH + Duration::from_secs(since))? {
        read_file(&file, &mut marks);
    }
    marks.retain(|_, at| *at >= since);
    Ok(oldest_first(marks))
}

/// Every `.jsonl` file below the folder that changed since then. Links aren't followed, so a loop of
/// them can't go on for ever.
fn changed_files(sessions: &Path, since: SystemTime) -> Result<Vec<PathBuf>, String> {
    let mut entries = match fs::read_dir(sessions) {
        Ok(found) => found.flatten().collect::<Vec<DirEntry>>(),
        Err(e) if e.kind() == ErrorKind::NotFound => Vec::new(),
        Err(e) => return Err(format!("Claude Code sessions couldn't be opened: {e}.")),
    };
    let mut files = Vec::new();
    while let Some(entry) = entries.pop() {
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_dir() {
            entries.extend(fs::read_dir(entry.path()).into_iter().flatten().flatten());
        } else if kind.is_file() && is_changed_session(&entry, since) {
            files.push(entry.path());
        }
    }
    Ok(files)
}

fn is_changed_session(entry: &DirEntry, since: SystemTime) -> bool {
    entry.path().extension().is_some_and(|end| end == "jsonl")
        && entry
            .metadata()
            .and_then(|found| found.modified())
            .is_ok_and(|changed| changed >= since)
}

/// Adds what the file holds, as far as it can be read.
fn read_file(path: &Path, marks: &mut Marks) {
    let Ok(file) = File::open(path) else {
        return;
    };
    let mut file = BufReader::new(file);
    let mut line = Vec::new();
    while let Ok(true) = next_line(&mut file, &mut line) {
        if let Some((folder, at)) = mark_in(&line) {
            let first = marks.entry((at / STRETCH_SECONDS, folder)).or_insert(at);
            *first = at.min(*first);
        }
    }
}

/// Puts the next line in `line`, or nothing when it is too long. False at the end of the file.
fn next_line(file: &mut impl BufRead, line: &mut Vec<u8>) -> io::Result<bool> {
    line.clear();
    let most = LONGEST_LINE as u64 + 1;
    if file.by_ref().take(most).read_until(b'\n', line)? == 0 {
        return Ok(false);
    }
    if line.len() > LONGEST_LINE && !line.ends_with(b"\n") {
        line.clear();
        file.skip_until(b'\n')?;
    }
    Ok(true)
}

/// The folder and time of a line, when it is whole and has both.
fn mark_in(line: &[u8]) -> Option<(PathBuf, u64)> {
    let line: Line = serde_json::from_slice(line).ok()?;
    Some((line.cwd, seconds(&line.timestamp)?))
}

fn oldest_first(marks: Marks) -> Vec<Mark> {
    let mut marks: Vec<Mark> = marks
        .into_iter()
        .map(|((_, folder), at)| Mark { folder, at })
        .collect();
    marks.sort_by_key(|mark| mark.at);
    marks
}

/// Seconds since 1970 of an ISO 8601 time such as `2026-12-09T13:47:05.123Z` or one ending in
/// `+01:00`. A time that doesn't say its zone, or is before 1970, gives nothing.
fn seconds(time: &str) -> Option<u64> {
    let (date, rest) = time.split_once('T')?;
    let (clock, ahead) = match rest.strip_suffix('Z') {
        Some(clock) => (clock, 0),
        None => {
            let (clock, zone) = rest.split_at(rest.find(['+', '-'])?);
            (clock, zone_seconds(zone)?)
        }
    };
    let clock = clock.split_once('.').map_or(clock, |(whole, _)| whole);
    let [year, month, day] = numbers(date, '-', [4, 2, 2])?;
    let [hour, minute, second] = numbers(clock, ':', [2, 2, 2])?;
    let real = year >= 1970
        && (1..=12).contains(&month)
        && (1..=days_in(year, month)).contains(&day)
        && hour < 24
        && minute < 60
        && second < 60;
    if !real {
        return None;
    }
    let here = days_since_1970(year, month, day) * 86_400 + hour * 3600 + minute * 60 + second;
    u64::try_from(here - ahead).ok()
}

/// How far ahead of UTC a zone such as `+05:30` is, in seconds.
fn zone_seconds(zone: &str) -> Option<i64> {
    let (sign, zone) = match zone.split_at_checked(1)? {
        ("+", zone) => (1, zone),
        ("-", zone) => (-1, zone),
        _ => return None,
    };
    let [hours, minutes] = numbers(zone, ':', [2, 2])?;
    (hours < 24 && minutes < 60).then_some(sign * (hours * 3600 + minutes * 60))
}

/// Exactly these numbers, each with its own count of digits.
fn numbers<const N: usize>(text: &str, between: char, digits: [usize; N]) -> Option<[i64; N]> {
    let mut parts = text.split(between);
    let mut found = [0; N];
    for (number, wanted) in found.iter_mut().zip(digits) {
        let part = parts.next()?;
        if part.len() != wanted || !part.bytes().all(|byte| byte.is_ascii_digit()) {
            return None;
        }
        *number = part.parse().ok()?;
    }
    parts.next().is_none().then_some(found)
}

fn days_in(year: i64, month: i64) -> i64 {
    match month {
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

/// Counts years from March, so a leap day is the last day of its year.
fn days_since_1970(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let day_of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let leap_days = year / 4 - year / 100 + year / 400;
    // 719468 days lie between 1 March of year 0 and 1970.
    year * 365 + leap_days + day_of_year - 719_468
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    /// 2026-12-09T13:45:00Z, the start of a stretch.
    const NOON: u64 = 1_796_823_900;

    fn line(time: &str, folder: &str) -> String {
        format!(r#"{{"timestamp":"{time}","cwd":"{folder}"}}"#)
    }

    fn session(root: &Path, name: &str, lines: &[String]) -> PathBuf {
        let path = root.join(name);
        fs::create_dir_all(path.parent().expect("a folder above")).expect("a folder");
        fs::write(&path, lines.join("\n")).expect("a session");
        path
    }

    fn sessions(lines: &[String]) -> TempDir {
        let root = tempfile::tempdir().expect("a folder");
        session(root.path(), "booking/one.jsonl", lines);
        root
    }

    fn marks(root: &Path) -> Vec<(String, u64)> {
        let found = read(root, 0).expect("sessions");
        found
            .into_iter()
            .map(|mark| (mark.folder.display().to_string(), mark.at))
            .collect()
    }

    fn mark(folder: &str, at: u64) -> (String, u64) {
        (folder.to_owned(), at)
    }

    #[test]
    fn a_folder_has_one_mark_every_five_minutes_and_the_oldest_comes_first() {
        let root = sessions(&[
            line("2026-12-09T13:50:00Z", "/work/booking"),
            line("2026-12-09T13:49:59.999Z", "/work/booking"),
            line("2026-12-09T13:46:00Z", "/work/shop"),
            line("2026-12-09T13:45:00.000Z", "/work/booking"),
        ]);
        session(
            root.path(),
            "booking/one/subagents/two.jsonl",
            &[line("2026-12-09T13:47:05Z", "/work/shop")],
        );

        assert_eq!(
            marks(root.path()),
            [
                mark("/work/booking", NOON),
                mark("/work/shop", NOON + 60),
                mark("/work/booking", NOON + 300),
            ]
        );
    }

    #[test]
    fn only_session_files_that_changed_since_then_are_read() {
        let root = tempfile::tempdir().expect("a folder");
        let lines = |folder| [line("2026-12-09T13:45:00Z", folder)];
        let old = session(root.path(), "a/old.jsonl", &lines("/old"));
        let new = session(root.path(), "a/new.jsonl", &lines("/new"));
        session(root.path(), "a/notes.json", &lines("/notes"));
        for (path, changed) in [(old, NOON - 1), (new, NOON)] {
            let file = File::options().write(true).open(path).expect("a file");
            file.set_modified(UNIX_EPOCH + Duration::from_secs(changed))
                .expect("a time");
        }

        let found = read(root.path(), NOON).expect("sessions");

        assert_eq!(
            found,
            [Mark {
                folder: "/new".into(),
                at: NOON
            }]
        );
    }

    #[test]
    fn a_session_begun_long_before_brings_only_what_came_since() {
        let root = sessions(&[
            line("2026-10-01T09:00:00Z", "/work/booking"),
            line("2026-12-09T13:45:00Z", "/work/booking"),
        ]);
        let found = read(root.path(), NOON).expect("sessions");
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].at, NOON);
    }

    #[test]
    fn nothing_said_in_a_session_comes_back() {
        let said = "the launch is secret";
        let root = sessions(&[
            format!(
                r#"{{"type":"user","message":{{"content":"{said}","cwd":"/{said}"}},"timestamp":"2026-12-09T13:45:00Z","cwd":"/work","summary":"{said}"}}"#
            ),
            format!(r#"{{"timestamp":"{said}","cwd":"/work"}}"#),
            format!(r#"{{"message":"{said}""#),
            said.to_owned(),
        ]);

        let found = read(root.path(), 0).expect("sessions");
        let problem = read(&root.path().join("booking/one.jsonl"), 0).expect_err("not a folder");

        let returned = serde_json::to_string(&found).expect("marks");
        assert_eq!(found.len(), 1);
        assert!(!returned.contains(said));
        assert!(!problem.contains(said));
        assert!(problem.ends_with('.'));
    }

    #[test]
    fn a_line_that_is_broken_or_lacks_something_is_passed_over() {
        let root = sessions(&[
            "not json".to_owned(),
            String::new(),
            r#"{"timestamp":"2026-12-09T13:45:00Z"}"#.to_owned(),
            r#"{"cwd":"/work"}"#.to_owned(),
            r#"{"timestamp":5,"cwd":"/work"}"#.to_owned(),
            line("2026-12-09T13:45:00Z", "/work"),
            r#"{"timestamp":"2026-12-09T14:45:00Z","cwd":"/wo"#.to_owned(),
        ]);
        fs::write(root.path().join("bytes.jsonl"), [0xff, 0xfe, b'\n']).expect("a file");

        assert_eq!(marks(root.path()), [mark("/work", NOON)]);
    }

    #[test]
    fn a_line_over_50_mb_is_skipped_and_the_next_one_is_read() {
        let long = |bytes: usize, folder: &str| {
            let start = line("2026-12-09T13:45:00Z", folder);
            let start = start.trim_end_matches('}');
            let filler = "x".repeat(bytes - start.len() - r#","message":""}"#.len());
            format!(r#"{start},"message":"{filler}"}}"#)
        };
        let root = sessions(&[
            long(LONGEST_LINE + 1, "/too-long"),
            long(LONGEST_LINE, "/longest"),
            line("2026-12-09T13:45:00Z", "/after"),
        ]);

        assert_eq!(
            marks(root.path()),
            [mark("/after", NOON), mark("/longest", NOON)]
        );
    }

    #[test]
    fn a_folder_that_is_not_there_has_no_sessions() {
        let root = tempfile::tempdir().expect("a folder");

        assert_eq!(read(&root.path().join("gone"), 0), Ok(Vec::new()));
    }

    #[cfg(unix)]
    #[test]
    fn a_file_that_can_not_be_read_is_passed_over() {
        use std::os::unix::fs::PermissionsExt;
        let root = sessions(&[line("2026-12-09T13:45:00Z", "/work")]);
        let closed = session(
            root.path(),
            "closed.jsonl",
            &[line("2026-12-09T13:45:00Z", "/closed")],
        );
        fs::set_permissions(&closed, fs::Permissions::from_mode(0o000)).expect("closed");
        std::os::unix::fs::symlink(root.path(), root.path().join("loop")).expect("a link");
        let mut found = Marks::new();

        // Whoever runs the tests as root can open it anyway.
        if File::open(&closed).is_err() {
            assert_eq!(marks(root.path()), [mark("/work", NOON)]);
        }
        read_file(&root.path().join("gone.jsonl"), &mut found);
        read_file(root.path(), &mut found);

        assert!(found.is_empty());
    }

    #[test]
    fn a_time_says_the_same_moment_in_any_zone() {
        let noon = Some(NOON);

        assert_eq!(seconds("2026-12-09T13:45:00Z"), noon);
        assert_eq!(seconds("2026-12-09T13:45:00.123456Z"), noon);
        assert_eq!(seconds("2026-12-09T13:45:00+00:00"), noon);
        assert_eq!(seconds("2026-12-09T19:15:00.5+05:30"), noon);
        assert_eq!(seconds("2026-12-09T05:45:00-08:00"), noon);
        assert_eq!(seconds("2026-12-10T00:45:00+11:00"), noon);
    }

    #[test]
    fn a_time_either_side_of_a_clock_change_comes_out_right() {
        // In London the clocks went forward at 01:00 UTC on 29 March.
        assert_eq!(seconds("2026-03-29T00:59:59+00:00"), Some(1_774_745_999));
        assert_eq!(seconds("2026-03-29T02:00:00+01:00"), Some(1_774_746_000));
        // They went back on 25 October, so half past one came twice.
        assert_eq!(seconds("2026-10-25T01:30:00+01:00"), Some(1_792_888_200));
        assert_eq!(seconds("2026-10-25T01:30:00+00:00"), Some(1_792_891_800));
    }

    #[test]
    fn leap_days_and_the_end_of_a_year_come_out_right() {
        assert_eq!(seconds("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(seconds("2000-02-29T00:00:00Z"), Some(951_782_400));
        assert_eq!(seconds("2024-02-29T00:00:00Z"), Some(1_709_164_800));
        assert_eq!(seconds("2024-03-01T00:00:00Z"), Some(1_709_251_200));
        assert_eq!(seconds("2026-12-31T23:59:59Z"), Some(1_798_761_599));
        assert_eq!(seconds("2027-01-01T00:00:00Z"), Some(1_798_761_600));
    }

    #[test]
    fn a_time_that_can_not_be_is_passed_over() {
        for time in [
            "2026-02-29T00:00:00Z",
            "2100-02-29T00:00:00Z",
            "2026-13-01T00:00:00Z",
            "2026-12-09T24:00:00Z",
            "2026-12-09T13:45:00",
            "2026-12-09T13:45Z",
            "2026-12-09 13:45:00Z",
            "2026-12-09T13:45:00+1:00",
            "1969-12-31T23:59:59Z",
            "1970-01-01T00:00:00+01:00",
            "+026-12-09T13:45:00Z",
            "é026-12-09T13:45:00é",
            "",
        ] {
            assert_eq!(seconds(time), None, "{time}");
        }
    }
}
