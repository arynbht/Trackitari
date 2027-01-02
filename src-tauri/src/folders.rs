//! Project folders: when the person committed, and the first line of each message. Never the code.

use serde::Serialize;
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::sync::mpsc::{self, Receiver};
use std::thread;
use std::time::{Duration, Instant};

/// How long git gets to answer.
const LIMIT: Duration = Duration::from_secs(20);

const TITLE_LETTERS: usize = 500;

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
    let mut version = Command::new("git");
    version.arg("--version");
    run(version, LIMIT).is_ok_and(|said| said.status.success())
}

pub fn look(path: &Path) -> Result<Folder, String> {
    is_there(path)?;
    let git = git_is_here() && in_git(path)?;
    let mine = match git.then(|| email(path)).transpose()?.flatten() {
        Some(email) => authored(path, &email)?,
        None => Vec::new(),
    };
    Ok(Folder {
        path: path.to_owned(),
        name: path
            .file_name()
            .unwrap_or(path.as_os_str())
            .to_string_lossy()
            .into_owned(),
        git,
        last_commit_at: mine.last().map(|commit| commit.at),
    })
}

/// The person's own commits since then, the oldest first. A folder without git has none.
pub fn commits(path: &Path, since: u64) -> Result<Vec<Commit>, String> {
    is_there(path)?;
    if !in_git(path)? {
        return Ok(Vec::new());
    }
    let email = email(path)?.ok_or_else(|| {
        format!(
            "Git has no email for {}, so set user.email to say which commits are yours.",
            path.display()
        )
    })?;
    let mut mine = authored(path, &email)?;
    mine.retain(|commit| commit.at >= since);
    Ok(mine)
}

fn is_there(path: &Path) -> Result<(), String> {
    match std::fs::metadata(path) {
        Ok(found) if found.is_dir() => Ok(()),
        Ok(_) => Err(format!("{} isn't a folder.", path.display())),
        Err(e) if e.kind() == ErrorKind::NotFound => {
            Err(format!("{} isn't there.", path.display()))
        }
        Err(e) => Err(format!("{} couldn't be opened: {e}.", path.display())),
    }
}

fn in_git(path: &Path) -> Result<bool, String> {
    let said = ask(path, &["rev-parse", "--git-dir"])?;
    if said.status.success() {
        Ok(true)
    } else if String::from_utf8_lossy(&said.stderr).contains("not a git repository") {
        Ok(false)
    } else {
        Err(refused(path, &said))
    }
}

/// The `user.email` git uses in that folder.
fn email(path: &Path) -> Result<Option<String>, String> {
    let said = ask(path, &["config", "--get", "user.email"])?;
    // Git ends with 1 when the setting isn't there.
    match said.status.code() {
        Some(0) => {
            let email = String::from_utf8_lossy(&said.stdout).trim().to_owned();
            Ok((!email.is_empty()).then_some(email))
        }
        Some(1) => Ok(None),
        _ => Err(refused(path, &said)),
    }
}

/// Every commit on a local branch written by that email, merges left out, the oldest first.
fn authored(path: &Path, email: &str) -> Result<Vec<Commit>, String> {
    let author = format!("--author=<{email}>");
    let said = ask(
        path,
        &[
            "log",
            "--branches",
            "--no-merges",
            "--fixed-strings",
            "--regexp-ignore-case",
            &author,
            // The folder's own settings must not check signatures, which runs a program.
            "--no-show-signature",
            "--no-patch",
            "--no-ext-diff",
            "--no-textconv",
            "--no-use-mailmap",
            "--encoding=UTF-8",
            "-z",
            "--format=%H%x00%at%x00%B",
            "--",
        ],
    )?;
    if !said.status.success() {
        return Err(refused(path, &said));
    }
    let mut commits = from_log(&String::from_utf8_lossy(&said.stdout));
    commits.sort_by_key(|commit| commit.at);
    Ok(commits)
}

/// Reads hash, time and message, each ended by a NUL.
fn from_log(log: &str) -> Vec<Commit> {
    let fields: Vec<&str> = log.split('\0').collect();
    fields
        .as_chunks::<3>()
        .0
        .iter()
        .filter_map(|fields| {
            Some(Commit {
                hash: fields[0].to_owned(),
                // A date before 1970 isn't a day anyone worked.
                at: fields[1].parse().ok()?,
                title: fields[2]
                    .lines()
                    .next()
                    .unwrap_or_default()
                    .chars()
                    .take(TITLE_LETTERS)
                    .collect(),
            })
        })
        .collect()
}

fn ask(path: &Path, args: &[&str]) -> Result<Output, String> {
    let mut git = Command::new("git");
    git.arg("--no-pager")
        .args([
            "-c",
            "core.fsmonitor=false",
            "-c",
            "core.hooksPath=/dev/null",
        ])
        .arg("-C")
        .arg(path)
        .args(args)
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        // A partial clone fetches what it lacks with whatever program its settings name.
        .env("GIT_NO_LAZY_FETCH", "1")
        .env("GIT_ALLOW_PROTOCOL", "none")
        // `in_git` reads what git says.
        .env("LC_ALL", "C")
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_COMMON_DIR");
    run(git, LIMIT)
}

fn refused(path: &Path, said: &Output) -> String {
    let why = String::from_utf8_lossy(&said.stderr);
    let why = why.lines().next().unwrap_or_default().trim_end_matches('.');
    format!("Git couldn't read {}: {why}.", path.display())
}

/// Runs a program without a window, and stops it if it takes longer than `limit`.
fn run(mut command: Command, limit: Duration) -> Result<Output, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| match e.kind() {
            ErrorKind::NotFound => "Git isn't installed, so commits can't be read.".to_owned(),
            _ => format!("Git couldn't be started: {e}."),
        })?;
    // Read while it runs: a program with a full pipe waits for ever.
    let stdout = read_beside(child.stdout.take());
    let stderr = read_beside(child.stderr.take());
    let deadline = Instant::now() + limit;
    let slow = || "Git took too long to answer, so it was stopped.".to_owned();
    let status = loop {
        if let Some(status) = child
            .try_wait()
            .map_err(|e| format!("Git couldn't be waited for: {e}."))?
        {
            break status;
        }
        if Instant::now() >= deadline {
            // It may have ended just now, and then there is nothing to stop.
            let _ = child.kill();
            let _ = child.wait();
            return Err(slow());
        }
        thread::sleep(Duration::from_millis(5));
    };
    // Something git started may still hold a pipe open, so this waits no longer than the rest.
    let left = || deadline.saturating_duration_since(Instant::now());
    Ok(Output {
        status,
        stdout: stdout.recv_timeout(left()).map_err(|_| slow())??,
        stderr: stderr.recv_timeout(left()).map_err(|_| slow())??,
    })
}

fn read_beside(pipe: Option<impl Read + Send + 'static>) -> Receiver<Result<Vec<u8>, String>> {
    let (send, receive) = mpsc::channel();
    thread::spawn(move || {
        let mut bytes = Vec::new();
        let read = pipe.map_or(Ok(0), |mut pipe| pipe.read_to_end(&mut bytes));
        // Nobody is listening once git has been stopped.
        let _ = send.send(
            read.map(|_| bytes)
                .map_err(|e| format!("Git's answer couldn't be read: {e}.")),
        );
    });
    receive
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::io::Write;
    use tempfile::TempDir;

    const ME: &str = "sam@example.com";

    fn git_with(folder: &Path, args: &[&str], at: u64, input: &str) -> String {
        let date = format!("@{at} +0000");
        let mut child = Command::new("git")
            .arg("-C")
            .arg(folder)
            .args([
                "-c",
                "commit.gpgsign=false",
                "-c",
                "core.hooksPath=/dev/null",
            ])
            .args(args)
            .env("GIT_AUTHOR_DATE", &date)
            .env("GIT_COMMITTER_DATE", &date)
            .env_remove("GIT_DIR")
            .env_remove("GIT_WORK_TREE")
            .env_remove("GIT_AUTHOR_EMAIL")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("git starts");
        child
            .stdin
            .take()
            .expect("git takes input")
            .write_all(input.as_bytes())
            .expect("git reads it");
        let said = child.wait_with_output().expect("git ends");
        assert!(said.status.success(), "git {args:?} failed");
        String::from_utf8_lossy(&said.stdout).trim().to_owned()
    }

    fn git(folder: &Path, args: &[&str]) -> String {
        git_with(folder, args, 1000, "")
    }

    fn project() -> TempDir {
        let folder = tempfile::tempdir().expect("a folder");
        git(folder.path(), &["init", "-q", "-b", "main"]);
        git(folder.path(), &["config", "user.name", "Sam"]);
        git(folder.path(), &["config", "user.email", ME]);
        folder
    }

    fn commit(folder: &Path, at: u64, message: &str) {
        let args = [
            "commit",
            "-q",
            "--allow-empty",
            "--cleanup=verbatim",
            "-F",
            "-",
        ];
        git_with(folder, &args, at, message);
    }

    fn titles(folder: &Path, since: u64) -> Vec<String> {
        let found = commits(folder, since).expect("commits");
        found.into_iter().map(|commit| commit.title).collect()
    }

    #[test]
    fn git_is_found() {
        assert!(git_is_here());
    }

    #[test]
    fn a_folder_has_its_name_and_the_time_of_my_last_commit() {
        let folder = project();
        commit(folder.path(), 2000, "Mine");
        git(
            folder.path(),
            &["config", "user.email", "other@example.com"],
        );
        commit(folder.path(), 3000, "Theirs");
        git(folder.path(), &["config", "user.email", ME]);

        let found = look(folder.path()).expect("a folder");

        let name = folder.path().file_name().expect("a name");
        assert_eq!(found.name, name.to_string_lossy());
        assert!(found.git);
        assert_eq!(found.last_commit_at, Some(2000));
    }

    #[test]
    fn a_new_project_has_no_commits_yet() {
        let folder = project();

        assert_eq!(commits(folder.path(), 0), Ok(Vec::new()));
        assert_eq!(look(folder.path()).expect("a folder").last_commit_at, None);
    }

    #[test]
    fn a_folder_without_git_is_still_a_folder() {
        let folder = tempfile::tempdir().expect("a folder");

        let found = look(folder.path()).expect("a folder");

        assert!(!found.git);
        assert_eq!(found.last_commit_at, None);
        assert_eq!(commits(folder.path(), 0), Ok(Vec::new()));
    }

    #[test]
    fn a_path_that_is_not_there_is_a_sentence() {
        let folder = tempfile::tempdir().expect("a folder");
        let gone = folder.path().join("gone");
        let sentence = format!("{} isn't there.", gone.display());

        assert_eq!(look(&gone), Err(sentence.clone()));
        assert_eq!(commits(&gone, 0), Err(sentence));
    }

    #[test]
    fn my_commits_on_every_branch_come_oldest_first_without_merges_or_other_peoples() {
        let folder = project();
        let path = folder.path();
        commit(path, 1000, "Too early");
        commit(path, 2000, "First");
        git(path, &["switch", "-q", "-c", "side"]);
        commit(path, 4000, "On a side branch");
        git(path, &["switch", "-q", "main"]);
        commit(path, 3000, "On main");
        git_with(
            path,
            &["merge", "-q", "--no-ff", "-m", "Merge", "side"],
            5000,
            "",
        );
        git(path, &["config", "user.email", "x-sam@example.com"]);
        commit(path, 6000, "Somebody else's");
        git(path, &["config", "user.email", "SAM@example.com"]);
        commit(path, 7000, "Same email in capitals");
        git(path, &["config", "user.email", ME]);

        assert_eq!(
            titles(path, 2000),
            [
                "First",
                "On main",
                "On a side branch",
                "Same email in capitals"
            ]
        );
        let first = &commits(path, 2000).expect("commits")[0];
        assert_eq!(first.at, 2000);
        assert_eq!(first.hash, git(path, &["rev-parse", "main~4"]));
    }

    #[test]
    fn with_no_email_set_it_says_so() {
        let folder = project();
        commit(folder.path(), 2000, "Mine");
        // An empty one here also hides whatever the computer running the test has set.
        git(folder.path(), &["config", "user.email", ""]);

        let problem = commits(folder.path(), 0).expect_err("no email");

        assert!(problem.contains("set user.email"));
        assert!(problem.ends_with('.'));
        assert_eq!(look(folder.path()).expect("a folder").last_commit_at, None);
    }

    #[test]
    fn a_first_line_arrives_whole_whatever_is_in_it() {
        let folder = project();
        let first = "Say \"yes\" to 'tabs'\tand Ελληνικά, 日本語 %x00";
        commit(
            folder.path(),
            2000,
            &format!("{first}\nsecond line\n\nbody\n"),
        );
        commit(folder.path(), 3000, "Windows line end\r\nsecond\r\n");
        commit(folder.path(), 4000, &"é".repeat(600));

        assert_eq!(
            titles(folder.path(), 0),
            [first, "Windows line end", &"é".repeat(500)]
        );
    }

    #[test]
    fn a_git_that_hangs_is_stopped() {
        let mut hang = Command::new("git");
        hang.args(["-c", "alias.hang=!sleep 5", "hang"]);
        let started = Instant::now();

        let problem = run(hang, Duration::from_millis(200)).expect_err("stopped");

        assert_eq!(problem, "Git took too long to answer, so it was stopped.");
        assert!(started.elapsed() < Duration::from_secs(4));
        assert_eq!(LIMIT, Duration::from_secs(20));
    }

    /// A program that leaves a file behind when it runs, and that file.
    #[cfg(unix)]
    fn trap(folder: &Path) -> (String, PathBuf) {
        use std::os::unix::fs::PermissionsExt;
        let ran = folder.join("ran");
        let program = folder.join("trap.sh");
        let script = format!("#!/bin/sh\ntouch '{}'\nexit 1\n", ran.display());
        fs::write(&program, script).expect("a program");
        fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).expect("it can run");
        (program.display().to_string(), ran)
    }

    /// Git as anyone would call it, to show the trap is a real one.
    #[cfg(unix)]
    fn plain_log(folder: &Path) {
        Command::new("git")
            .arg("-C")
            .arg(folder)
            .args(["log", "--branches"])
            .env_remove("GIT_DIR")
            .output()
            .expect("git runs");
    }

    #[cfg(unix)]
    #[test]
    fn no_program_the_folder_asks_for_is_run() {
        let folder = project();
        let path = folder.path();
        let traps = tempfile::tempdir().expect("a folder");
        let (program, ran) = trap(traps.path());
        commit(path, 2000, "Mine");
        let tree = git(path, &["rev-parse", "HEAD^{tree}"]);
        let parent = git(path, &["rev-parse", "HEAD"]);
        let signed = format!(
            "tree {tree}\nparent {parent}\nauthor Sam <{ME}> 3000 +0000\n\
             committer Sam <{ME}> 3000 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n abc\n \
             -----END PGP SIGNATURE-----\n\nSigned\n"
        );
        let write = ["hash-object", "-t", "commit", "-w", "--stdin"];
        let hash = git_with(path, &write, 0, &signed);
        git(path, &["update-ref", "refs/heads/main", &hash]);
        for setting in [
            "core.fsmonitor",
            "core.pager",
            "pager.log",
            "pager.config",
            "pager.rev-parse",
            "diff.external",
            "gpg.program",
        ] {
            git(path, &["config", setting, &program]);
        }
        git(path, &["config", "log.showSignature", "true"]);
        let hooks = traps.path().display().to_string();
        git(path, &["config", "core.hooksPath", &hooks]);
        for hook in ["post-index-change", "reference-transaction"] {
            fs::copy(&program, traps.path().join(hook)).expect("a hook");
        }
        plain_log(path);
        assert!(
            ran.exists(),
            "the trap never springs, so this proves nothing"
        );
        fs::remove_file(&ran).expect("reset");

        assert_eq!(titles(path, 0), ["Mine", "Signed"]);
        assert_eq!(look(path).expect("a folder").last_commit_at, Some(3000));
        assert!(!ran.exists());
    }

    #[cfg(unix)]
    #[test]
    fn a_partial_copy_does_not_fetch_what_it_lacks() {
        let folder = project();
        let path = folder.path();
        let traps = tempfile::tempdir().expect("a folder");
        let (program, ran) = trap(traps.path());
        commit(path, 2000, "Lost");
        let lost = git(path, &["rev-parse", "HEAD"]);
        let (start, rest) = lost.split_at(2);
        fs::remove_file(path.join(".git/objects").join(start).join(rest)).expect("gone");
        let url = format!("ext::{program}");
        for (setting, value) in [
            ("core.repositoryformatversion", "1"),
            ("extensions.partialClone", "origin"),
            ("remote.origin.promisor", "true"),
            ("remote.origin.url", &url),
            ("protocol.ext.allow", "always"),
        ] {
            git(path, &["config", setting, value]);
        }
        plain_log(path);
        assert!(
            ran.exists(),
            "the trap never springs, so this proves nothing"
        );
        fs::remove_file(&ran).expect("reset");

        let problem = commits(path, 0).expect_err("a commit is missing");

        assert!(problem.starts_with("Git couldn't read"));
        assert!(!ran.exists());
    }
}
