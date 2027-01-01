//! Project folders: when the person committed, and the first line of each message. Never the code.

use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub path: PathBuf,
    pub name: String,
    pub git: bool,
    /// Seconds since 1970.
    pub last_commit_at: Option<u64>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Commit {
    pub hash: String,
    /// Seconds since 1970.
    pub at: u64,
    pub title: String,
}

pub fn git_is_here() -> bool {
    false
}

pub fn look(path: &Path) -> Result<Folder, String> {
    Err(format!("{} can't be read yet.", path.display()))
}

pub fn commits(path: &Path, _since: u64) -> Result<Vec<Commit>, String> {
    Err(format!("{} can't be read yet.", path.display()))
}
