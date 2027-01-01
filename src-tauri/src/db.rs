//! The one data file. The screens send SQL; the rules that must hold are in the schema.

use crate::backup;
use rusqlite::types::{ToSqlOutput, Value as Sql, ValueRef};
use rusqlite::{Connection, params_from_iter};
use serde::Deserialize;
use serde_json::Value;
use std::path::Path;
use std::sync::{Mutex, MutexGuard};

/// Each file runs once, in order. Add new ones at the end and never change an old one.
const MIGRATIONS: &[&str] = &[
    include_str!("../../migrations/0001_base.sql"),
    include_str!("../../migrations/0002_money_and_tools.sql"),
    include_str!("../../migrations/0003_expenses_and_files.sql"),
    include_str!("../../migrations/0004_credits_and_repeats.sql"),
    include_str!("../../migrations/0005_estimates_and_imports.sql"),
    include_str!("../../migrations/0006_targets_choices_and_agreed.sql"),
    include_str!("../../migrations/0007_claude_code_problem.sql"),
];

/// The version of the data this app keeps.
pub const LATEST: usize = MIGRATIONS.len();

pub const NEWER: &str =
    "Your data was saved by a newer Trackitari. Install the newest version to open it.";

pub struct Db(Mutex<Connection>);

#[derive(Deserialize)]
pub struct Statement {
    sql: String,
    #[serde(default)]
    params: Vec<Value>,
}

type Answer<T> = Result<T, String>;

fn said(error: rusqlite::Error) -> String {
    match error {
        rusqlite::Error::SqliteFailure(_, Some(message)) => message,
        other => other.to_string(),
    }
}

/// Why the data didn't open, in words for whoever sees it.
fn unopened(error: rusqlite::Error) -> String {
    use rusqlite::ErrorCode::{
        CannotOpen, DatabaseBusy, DatabaseCorrupt, NotADatabase, PermissionDenied, ReadOnly,
    };
    match error.sqlite_error_code() {
        Some(NotADatabase | DatabaseCorrupt) => "The file your data is in is damaged.".into(),
        Some(DatabaseBusy) => "Another program is using the file your data is in.".into(),
        Some(CannotOpen | PermissionDenied | ReadOnly) => {
            "This computer doesn't let Trackitari read and save the file your data is in.".into()
        }
        _ => format!("{}.", said(error).trim_end_matches('.')),
    }
}

struct Param<'a>(&'a Value);

impl rusqlite::ToSql for Param<'_> {
    fn to_sql(&self) -> rusqlite::Result<ToSqlOutput<'_>> {
        Ok(match self.0 {
            Value::Null => ToSqlOutput::Owned(Sql::Null),
            Value::Bool(b) => ToSqlOutput::Owned(Sql::Integer(i64::from(*b))),
            Value::Number(n) => ToSqlOutput::Owned(match n.as_i64() {
                Some(i) => Sql::Integer(i),
                None => Sql::Real(n.as_f64().unwrap_or(0.0)),
            }),
            Value::String(s) => ToSqlOutput::Borrowed(ValueRef::Text(s.as_bytes())),
            other => ToSqlOutput::Owned(Sql::Text(other.to_string())),
        })
    }
}

fn to_json(value: ValueRef<'_>) -> Value {
    match value {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(i) => i.into(),
        ValueRef::Real(f) => f.into(),
        ValueRef::Text(t) | ValueRef::Blob(t) => String::from_utf8_lossy(t).into_owned().into(),
    }
}

/// How many of the migrations this data has had.
pub fn version(db: &Connection) -> rusqlite::Result<usize> {
    db.pragma_query_value(None, "user_version", |r| r.get(0))
}

/// Runs the migrations the data hasn't had, each as a whole or not at all.
pub fn bring_up_to_date(db: &mut Connection) -> rusqlite::Result<()> {
    for (i, sql) in MIGRATIONS.iter().enumerate().skip(version(db)?) {
        let tx = db.transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", i + 1)?;
        tx.commit()?;
    }
    Ok(())
}

impl Db {
    /// Opens the data, and brings it up to date. A copy is kept from before any update.
    pub fn open(path: &Path) -> Answer<Self> {
        let mut db = Connection::open(path).map_err(unopened)?;
        db.pragma_update(None, "journal_mode", "wal")
            .map_err(unopened)?;
        // Every save is on the disk before the app says it is, so a power cut loses nothing.
        db.pragma_update(None, "synchronous", "full")
            .map_err(unopened)?;
        db.pragma_update(None, "foreign_keys", true)
            .map_err(unopened)?;
        let done = version(&db).map_err(unopened)?;
        if done > LATEST {
            return Err(NEWER.into());
        }
        if done > 0 && done < LATEST {
            backup::before_update(path, done)?;
        }
        bring_up_to_date(&mut db).map_err(unopened)?;
        Ok(Self(Mutex::new(db)))
    }

    /// The open file. Nothing else can save through it until this is let go.
    pub fn hold(&self) -> MutexGuard<'_, Connection> {
        self.0.lock().unwrap_or_else(|broken| broken.into_inner())
    }

    /// Puts everything saved into the one file, so that the file alone is the data once the app has quit.
    pub fn settle(&self) -> Answer<()> {
        self.with(|db| db.query_row("pragma wal_checkpoint(truncate)", [], |_| Ok(())))
    }

    fn with<T>(&self, work: impl FnOnce(&mut Connection) -> rusqlite::Result<T>) -> Answer<T> {
        work(&mut self.hold()).map_err(said)
    }

    /// Runs one statement. Rows come back as lists, in the order the statement names its columns.
    pub fn run(&self, statement: &Statement) -> Answer<Vec<Vec<Value>>> {
        self.with(|db| {
            let mut query = db.prepare_cached(&statement.sql)?;
            let width = query.column_count();
            let mut rows = query.query(params_from_iter(statement.params.iter().map(Param)))?;
            let mut found = Vec::new();
            while let Some(row) = rows.next()? {
                let one = (0..width).map(|i| row.get_ref(i).map(to_json));
                found.push(one.collect::<rusqlite::Result<_>>()?);
            }
            Ok(found)
        })
    }

    /// Lets go of a change that was left half done, as when the window reloads in the middle of one.
    pub fn let_go(&self) -> Answer<()> {
        self.with(|db| {
            if db.is_autocommit() {
                Ok(())
            } else {
                db.execute_batch("rollback")
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn run(db: &Db, sql: &str, params: Value) -> Answer<Vec<Vec<Value>>> {
        db.run(&serde_json::from_value(json!({ "sql": sql, "params": params })).unwrap())
    }

    fn with_a_project(path: &Path) -> Db {
        let db = Db::open(path).unwrap();
        run(
            &db,
            "update business set rate_cents = 12000, round_minutes = 15",
            json!([]),
        )
        .unwrap();
        run(
            &db,
            "insert into clients (id, name, created_at) values ('c', 'Harbor', 'now')",
            json!([]),
        )
        .unwrap();
        run(&db, "insert into projects (id, client_id, name, created_at) values ('p', 'c', 'Site', 'now')", json!([])).unwrap();
        db
    }

    #[test]
    fn keeps_what_was_saved_with_its_rate_and_rounding() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("trackitari.db");
        let db = with_a_project(&path);
        run(&db, "insert into time_entries (id, project_id, work_date, minutes, created_at) values ('t', 'p', ?, ?, 'now')", json!(["2026-12-09", 50])).unwrap();
        drop(db);
        let db = Db::open(&path).unwrap();
        assert_eq!(
            run(
                &db,
                "select minutes, charge_minutes, rate_cents, note, started_at from time_entries",
                json!([])
            )
            .unwrap(),
            vec![vec![
                json!(50),
                json!(60),
                json!(12000),
                json!(""),
                Value::Null
            ]]
        );
        assert_eq!(
            run(&db, "pragma synchronous", json!([])).unwrap(),
            vec![vec![json!(2)]]
        );
    }

    #[test]
    fn data_from_the_first_version_is_kept_and_copied_before_the_update() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("trackitari.db");
        let old = Connection::open(&path).unwrap();
        old.execute_batch(MIGRATIONS[0]).unwrap();
        old.execute_batch(
            "insert into clients (id, name, created_at) values ('c', 'Harbor', 'now');
             insert into projects (id, client_id, name, created_at) values ('p', 'c', 'Site', 'now');
             insert into time_entries (id, project_id, work_date, minutes, created_at) values ('t', 'p', '2026-12-09', 50, 'now');
             pragma user_version = 1;",
        )
        .unwrap();
        drop(old);
        let db = Db::open(&path).unwrap();
        assert_eq!(
            run(
                &db,
                "select started, next_invoice, (select minutes from time_entries) from business",
                json!([])
            )
            .unwrap(),
            vec![vec![json!(1), json!(1001), json!(50)]]
        );
        let copies = backup::list(&path).unwrap();
        assert_eq!(copies.len(), 1);
        assert_eq!(
            (copies[0].why.as_str(), copies[0].entries),
            ("update", Some(1))
        );
    }

    #[test]
    fn a_change_left_half_done_is_let_go() {
        let folder = tempfile::tempdir().unwrap();
        let db = with_a_project(&folder.path().join("trackitari.db"));
        run(&db, "begin immediate", json!([])).unwrap();
        run(&db, "update clients set name = 'Half'", json!([])).unwrap();
        db.let_go().unwrap();
        db.let_go().unwrap();
        assert_eq!(
            run(&db, "select name from clients", json!([])).unwrap(),
            vec![vec![json!("Harbor")]]
        );
    }

    #[test]
    fn once_settled_the_file_alone_is_the_data() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("trackitari.db");
        let db = with_a_project(&path);
        db.settle().unwrap();
        let carried = folder.path().join("carried.db");
        std::fs::copy(&path, &carried).unwrap();
        let carried = Db::open(&carried).unwrap();
        assert_eq!(
            run(&carried, "select name from clients", json!([])).unwrap(),
            vec![vec![json!("Harbor")]]
        );
    }

    #[test]
    fn a_damaged_file_is_named_as_one() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("trackitari.db");
        std::fs::write(&path, "only some words in a file").unwrap();
        assert_eq!(
            Db::open(&path).err().as_deref(),
            Some("The file your data is in is damaged.")
        );
    }

    #[test]
    fn says_so_when_a_newer_version_saved_the_data() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("trackitari.db");
        let db = with_a_project(&path);
        run(&db, "pragma user_version = 99", json!([])).unwrap();
        drop(db);
        assert_eq!(Db::open(&path).err(), Some(NEWER.to_owned()));
    }
}
