//! The part of Trackitari that isn't a screen: the data file, its backups, the tray and the clock.

mod backup;
mod calendar;
mod db;
mod folders;
mod sessions;

use backup::Backup;
use db::{Db, Statement};
use folders::{Commit, Folder};
use serde::Serialize;
use serde_json::Value;
use sessions::Mark;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};
use std::thread::JoinHandle;
use std::time::{Duration, SystemTime};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};
use tauri_plugin_opener::OpenerExt;

type Opened = Result<(Arc<Db>, PathBuf), String>;

/// The person's data and where it is, or why it can't be opened. Every screen that asks gets to say so.
struct Data(RwLock<Opened>);

impl Data {
    fn open(&self) -> Opened {
        self.0
            .read()
            .unwrap_or_else(|broken| broken.into_inner())
            .clone()
    }
}

#[tauri::command]
fn db_run(data: State<'_, Data>, statement: Statement) -> Result<Vec<Vec<Value>>, String> {
    data.open()?.0.run(&statement)
}

/// The screens call this once as they start.
#[tauri::command]
fn db_start(data: State<'_, Data>) -> Result<(), String> {
    data.open()?.0.let_go()
}

#[tauri::command]
fn backup_list(data: State<'_, Data>) -> Result<Vec<Backup>, String> {
    backup::list(&data.open()?.1)
}

/// The copies there are to go back to while the data won't open. None when a newer app saved it: that
/// data is sound.
#[tauri::command(async)]
fn rescue_list(app: AppHandle, data: State<'_, Data>) -> Result<Vec<Backup>, String> {
    match data.open() {
        Err(why) if why != db::NEWER => backup::list(&data_file(&app)?),
        _ => Ok(Vec::new()),
    }
}

/// Puts a copy in the place of data that won't open, and opens that.
#[tauri::command(async)]
fn rescue(app: AppHandle, data: State<'_, Data>, name: String) -> Result<(), String> {
    let mut held = data.0.write().unwrap_or_else(|broken| broken.into_inner());
    if held.is_ok() {
        return Err("Your data is open already.".into());
    }
    backup::put_in_place(&data_file(&app)?, &name)?;
    let (db, file) = open_data(&app)?;
    keep_time(&app, file.clone());
    *held = Ok((db, file));
    Ok(())
}

/// How long a folder on a network has to answer before the screen stops waiting for it.
const LONGEST_LOOK: Duration = Duration::from_secs(8);
/// How long a tool has to be read. A folder may be on a drive that never answers, and the next tool waits.
const LONGEST_READ: Duration = Duration::from_secs(60);

/// Work on folders that may hang, with an end to the waiting.
async fn in_time<T: Send + 'static>(
    limit: Duration,
    slow: &str,
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    match tokio::time::timeout(limit, tauri::async_runtime::spawn_blocking(work)).await {
        Ok(done) => done.map_err(|e| format!("{e}."))?,
        Err(_) => Err(slow.into()),
    }
}

const NO_ANSWER_THERE: &str = "That folder didn't answer.";

/// When the newest copy in the second place was made. That may be a drive that never answers.
#[tauri::command]
async fn backup_second(data: State<'_, Data>) -> Result<Option<u64>, String> {
    let file = data.open()?.1;
    let look = move || backup::newest_in_second_place(&file);
    in_time(LONGEST_LOOK, NO_ANSWER_THERE, look).await
}

// The rest may take a while, so they run beside the window and not in front of it.

#[tauri::command(async)]
fn backup_now(data: State<'_, Data>) -> Result<(), String> {
    backup::now(&data.open()?.1)
}

/// Puts the data back as it was in one of the copies, after copying what is there now.
#[tauri::command(async)]
fn backup_restore(data: State<'_, Data>, name: String) -> Result<(), String> {
    let (db, file) = data.open()?;
    backup::restore(&db, &file, &name)
}

/// Erases the data and its copies. Says what couldn't be removed once the data was gone.
#[tauri::command(async)]
fn data_erase(data: State<'_, Data>, second_too: bool) -> Result<Option<String>, String> {
    let (db, file) = data.open()?;
    backup::erase(&db, &file, second_too)
}

#[tauri::command(async)]
fn backup_open(app: AppHandle, data: State<'_, Data>) -> Result<(), String> {
    let folder = backup::folder(&data.open()?.1)?;
    app.opener()
        .open_path(folder.display().to_string(), None::<&str>)
        .map_err(|e| format!("The folder didn't open: {e}."))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Tools {
    git: bool,
    claude_code: bool,
}

#[tauri::command(async)]
fn tools_found(app: AppHandle) -> Tools {
    Tools {
        git: folders::git_is_here(),
        claude_code: app
            .path()
            .home_dir()
            .is_ok_and(|home| sessions::folder(&home).is_dir()),
    }
}

#[tauri::command]
async fn folder_look(path: PathBuf) -> Result<Folder, String> {
    in_time(LONGEST_READ, NO_ANSWER_THERE, move || folders::look(&path)).await
}

#[tauri::command]
async fn folder_commits(path: PathBuf, since: u64) -> Result<Vec<Commit>, String> {
    let read = move || folders::commits(&path, since);
    in_time(LONGEST_READ, NO_ANSWER_THERE, read).await
}

#[tauri::command]
async fn sessions_read(app: AppHandle, since: u64) -> Result<Vec<Mark>, String> {
    let home = app.path().home_dir().map_err(|e| format!("{e}."))?;
    let read = move || sessions::read(&sessions::folder(&home), since);
    in_time(
        LONGEST_READ,
        "Claude Code's sessions took too long to read.",
        read,
    )
    .await
}

#[tauri::command]
async fn calendar_read(address: String) -> Result<String, String> {
    calendar::read(&address).await
}

/// One of the person's own folders. Not every Linux says where they are, so then it's the usual name.
fn own_folder(
    app: &AppHandle,
    known: tauri::Result<PathBuf>,
    usual: &str,
) -> Result<PathBuf, String> {
    known
        .or_else(|_| app.path().home_dir().map(|home| home.join(usual)))
        .map_err(|_| format!("Your {usual} folder couldn't be found."))
}

/// Names Windows keeps for itself, whatever comes after them.
const WINDOWS_OWN: [&str; 4] = ["CON", "PRN", "AUX", "NUL"];

fn is_windows_own(name: &str) -> bool {
    let first = name.split('.').next().unwrap_or_default().trim();
    let first = first.to_uppercase();
    let port = ["COM", "LPT"].iter().any(|port| {
        first
            .strip_prefix(port)
            .is_some_and(|n| n.chars().count() == 1 && n.chars().all(char::is_numeric))
    });
    port || WINDOWS_OWN.contains(&first.as_str())
}

/// As much of a name as every file system takes: some count letters, and some count bytes.
const LONGEST_NAME: usize = 200;

/// A name any of the three systems takes, as a stem and an ending, with nothing in it that leads out of
/// the folder.
fn file_name(name: &str) -> Result<(String, String), String> {
    let unseen = |c: char| matches!(c, '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}');
    let clean: String = name
        .chars()
        .filter(|&c| !c.is_control() && !unseen(c) && !"<>:\"/\\|?*".contains(c))
        .collect();
    let clean = clean
        .trim_start_matches(|c: char| c == '.' || c.is_whitespace())
        .trim_end_matches(|c: char| c == '.' || c.is_whitespace());
    if clean.is_empty() {
        return Err("That file needs a name.".into());
    }
    let (stem, end) = match clean.rfind('.') {
        Some(at) if clean.len() - at <= 10 => clean.split_at(at),
        _ => (clean, ""),
    };
    let mut stem = stem.to_owned();
    while stem.len() > LONGEST_NAME {
        stem.pop();
    }
    if is_windows_own(&stem) {
        stem.insert(0, '_');
    }
    Ok((stem, end.to_owned()))
}

/// Saves a file beside any older one of its name, and says where it went.
fn save_beside(folder: &Path, name: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    let (stem, end) = file_name(name)?;
    let failed = |e: std::io::Error| format!("The file didn't save: {e}.");
    for n in 1..1000 {
        let path = match n {
            1 => folder.join(format!("{stem}{end}")),
            _ => folder.join(format!("{stem} {n}{end}")),
        };
        match std::fs::File::create_new(&path) {
            Err(e) if e.kind() == ErrorKind::AlreadyExists => {}
            Err(e) => return Err(failed(e)),
            Ok(mut file) => {
                return match file.write_all(bytes).and_then(|()| file.sync_all()) {
                    Ok(()) => Ok(path),
                    Err(e) => {
                        // Half a file would look like a whole one.
                        let _ = std::fs::remove_file(&path);
                        Err(failed(e))
                    }
                };
            }
        }
    }
    Err("There are too many files by that name in Downloads.".into())
}

fn downloads(app: &AppHandle) -> Result<PathBuf, String> {
    own_folder(app, app.path().download_dir(), "Downloads")
}

/// Adds to the end of a file in this folder and in no other. Half a file is worse than none, so one that
/// can't be finished is removed.
fn add_to(folder: &Path, path: &Path, bytes: &[u8]) -> Result<(), String> {
    if path.parent() != Some(folder) {
        return Err("That file isn't in Downloads.".into());
    }
    std::fs::File::options()
        .append(true)
        .open(path)
        .and_then(|mut file| file.write_all(bytes))
        .map_err(|e| {
            let _ = std::fs::remove_file(path);
            format!("The file didn't save: {e}.")
        })
}

/// The next piece of a large file that `file_save` began.
#[tauri::command(async)]
fn file_add(app: AppHandle, path: PathBuf, bytes: Vec<u8>) -> Result<(), String> {
    add_to(&downloads(&app)?, &path, &bytes)
}

/// Saves a file the app made or kept into Downloads, and returns where it went.
#[tauri::command(async)]
fn file_save(app: AppHandle, name: String, bytes: Vec<u8>) -> Result<String, String> {
    let folder = downloads(&app)?;
    std::fs::create_dir_all(&folder).map_err(|e| format!("The file didn't save: {e}."))?;
    Ok(save_beside(&folder, &name, &bytes)?.display().to_string())
}

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Trackitari", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let mut tray = TrayIconBuilder::new()
        .tooltip("Trackitari")
        // On Windows a click on a tray icon opens its program, and the right button opens the menu. On
        // Linux every click opens the menu, whatever is asked for.
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
                && cfg!(windows)
            {
                show(tray.app_handle());
            }
        })
        .menu(&Menu::with_items(app, &[&open, &quit])?)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "quit" => app.exit(0),
            _ => show(app),
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn data_file(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app.path().app_data_dir().map_err(|e| format!("{e}."))?;
    std::fs::create_dir_all(&folder)
        .map_err(|e| format!("Your data folder couldn't be made: {e}."))?;
    Ok(folder.join("trackitari.db"))
}

fn open_data(app: &AppHandle) -> Opened {
    let file = data_file(app)?;
    Ok((Arc::new(Db::open(&file)?), file))
}

/// Work that runs beside the clock, one piece at a time. A piece that hangs holds up nothing but the next.
#[derive(Default)]
struct Beside(Option<JoinHandle<()>>);

impl Beside {
    /// Says whether it started, which it doesn't while the last piece is still at it.
    fn start(&mut self, work: impl FnOnce() + Send + 'static) -> bool {
        let free = self.0.as_ref().is_none_or(JoinHandle::is_finished);
        if free {
            self.0 = Some(std::thread::spawn(work));
        }
        free
    }
}

const NO_ANSWER: &str =
    "Your second place hasn't answered since the last copy, so this one is on this computer only.";

/// Today's copy is made here and now. The second place may be a drive that hangs, so it is beside.
fn daily_copy(app: &AppHandle, file: &Path, second: &mut Beside) {
    let failed = |app: &AppHandle, problem: String| {
        let _ = app.emit("backup-failed", problem);
    };
    match backup::daily(file, SystemTime::now()) {
        Err(problem) => failed(app, problem),
        Ok(None) => {}
        Ok(Some(name)) => {
            let (handle, file) = (app.clone(), file.to_owned());
            let started = second.start(move || {
                if let Err(problem) = backup::finish_daily(&file, &name) {
                    failed(&handle, problem);
                }
            });
            if !started {
                failed(app, NO_ANSWER.into());
            }
        }
    }
}

/// Every few minutes, for as long as the app runs. A sleeping computer catches up at the first tick.
fn keep_time(app: &AppHandle, file: PathBuf) {
    let app = app.clone();
    let mut second = Beside::default();
    tauri::async_runtime::spawn(async move {
        loop {
            daily_copy(&app, &file, &mut second);
            let _ = app.emit("tick", ());
            tokio::time::sleep(Duration::from_secs(300)).await;
        }
    });
}

fn start(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    tray(app.handle())?;
    let opened = open_data(app.handle());
    // Without the data nothing can run, but the window can still say what is wrong.
    if let Ok((_, file)) = &opened {
        keep_time(app.handle(), file.clone());
    }
    app.manage(Data(RwLock::new(opened)));
    Ok(())
}

/// The last thing the app does.
fn settle(app: &AppHandle) {
    if let Some(Ok((db, _))) = app.try_state::<Data>().map(|data| data.open())
        && let Err(problem) = db.settle()
    {
        eprintln!("{problem}");
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let built = tauri::Builder::default()
        // Two copies of the app never write to the data at once: opening it again shows the first.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(start)
        // Closing the window keeps the timer and the backups going. Quit is in the tray. Without the
        // data there is nothing to keep going, and opening the app again tries once more.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window
                    .try_state::<Data>()
                    .is_none_or(|data| data.open().is_err())
                {
                    window.app_handle().exit(0);
                    return;
                }
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            db_run,
            db_start,
            rescue_list,
            rescue,
            backup_list,
            backup_second,
            backup_now,
            backup_restore,
            backup_open,
            data_erase,
            tools_found,
            folder_look,
            folder_commits,
            sessions_read,
            calendar_read,
            file_save,
            file_add
        ])
        .build(tauri::generate_context!());
    match built {
        Ok(app) => app.run(|app, event| {
            if let RunEvent::Exit = event {
                settle(app);
            }
        }),
        Err(error) => {
            eprintln!("Trackitari couldn't start: {error}");
            std::process::exit(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::channel;

    /// The name a file got.
    fn saved(folder: &Path, name: &str) -> String {
        let path = save_beside(folder, name, b"x").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"x");
        path.strip_prefix(folder).unwrap().display().to_string()
    }

    #[test]
    fn a_saved_file_stays_in_its_folder_and_never_takes_the_place_of_another() {
        let folder = tempfile::tempdir().unwrap();
        let saved = |name: &str| saved(folder.path(), name);
        assert_eq!(saved("Receipt.pdf"), "Receipt.pdf");
        assert_eq!(saved("Receipt.pdf"), "Receipt 2.pdf");
        assert_eq!(saved("LICENSE"), "LICENSE");
        assert_eq!(saved("LICENSE"), "LICENSE 2");
        assert_eq!(saved("../../out:side.pdf"), "outside.pdf");
        assert!(save_beside(folder.path(), "..", b"x").is_err());
    }

    #[test]
    fn a_saved_file_gets_a_name_windows_takes() {
        let folder = tempfile::tempdir().unwrap();
        for (name, given) in [
            ("CON.pdf", "_CON.pdf"),
            ("nul", "_nul"),
            ("com1.tar.gz", "_com1.tar.gz"),
            ("LPT\u{b9}.csv", "_LPT\u{b9}.csv"),
            ("Console.pdf", "Console.pdf"),
            ("notes. . ", "notes"),
            ("a\tb\u{202e}<c>|\"d\"?*.pdf", "abcd.pdf"),
            (
                "Invoice 7 Oak & Ivy, Inc.pdf",
                "Invoice 7 Oak & Ivy, Inc.pdf",
            ),
            ("हिन्दी café.pdf", "हिन्दी café.pdf"),
        ] {
            assert_eq!(saved(folder.path(), name), given, "{name:?}");
        }
    }

    #[test]
    fn a_long_name_is_cut_and_keeps_its_ending() {
        let folder = tempfile::tempdir().unwrap();
        let name = saved(folder.path(), &format!("{}.pdf", "画".repeat(160)));
        assert!(name.starts_with("画画") && name.ends_with("画.pdf") && name.len() < 255);
    }

    #[test]
    fn a_folder_that_never_answers_is_not_waited_for() {
        let (let_go, hanging) = channel::<()>();
        let read = in_time(Duration::from_millis(20), "Too slow.", move || {
            let _ = hanging.recv();
            Ok(())
        });
        assert_eq!(
            tauri::async_runtime::block_on(read),
            Err("Too slow.".into())
        );
        drop(let_go);
    }

    #[test]
    fn a_large_file_is_added_to_in_its_own_folder_only() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("All.zip");
        std::fs::write(&path, "one").unwrap();
        add_to(folder.path(), &path, b", two").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"one, two");
        assert!(add_to(&folder.path().join("other"), &path, b"no").is_err());
        assert!(add_to(folder.path(), &folder.path().join("none.zip"), b"no").is_err());
        assert!(!folder.path().join("none.zip").exists());
    }

    #[test]
    fn work_that_hangs_holds_up_nothing_but_the_next_piece() {
        let mut beside = Beside::default();
        let (let_go, hanging) = channel::<()>();
        assert!(beside.start(move || {
            let _ = hanging.recv();
        }));
        assert!(!beside.start(|| {}));
        let_go.send(()).unwrap();
        while !beside.start(|| {}) {
            std::thread::yield_now();
        }
    }
}
