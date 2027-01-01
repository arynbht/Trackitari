//! Claude Code sessions: when each ran and in which folder. Never what was said in one.

use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize, Debug, PartialEq)]
pub struct Mark {
    pub folder: PathBuf,
    /// Seconds since 1970.
    pub at: u64,
}

/// Where Claude Code keeps its sessions.
pub fn folder(home: &Path) -> PathBuf {
    home.join(".claude").join("projects")
}

pub fn read(_sessions: &Path, _since: u64) -> Result<Vec<Mark>, String> {
    Err("Claude Code sessions can't be read yet.".into())
}
