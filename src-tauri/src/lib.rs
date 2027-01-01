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
use std::io::Write;
use std::path::{Path, PathBuf};
use std::thread::JoinHandle;
use std::time::{Duration, SystemTime};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_opener::OpenerExt;

/// The person's data and where it is, or why it can't be opened. Every screen that asks gets to say so.
struct Data(Result<(Db, PathBuf), String>);

impl Data {
    fn open(&self) -> Result<&(Db, PathBuf), String> {
        self.0.as_ref().map_err(Clone::clone)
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

/// How long a folder on a network has to answer before the screen stops waiting for it.
const LONGEST_LOOK: Duration = Duration::from_secs(8);

/// When the newest copy in the second place was made. That may be a drive that never answers.
#[tauri::command]
async fn backup_second(data: State<'_, Data>) -> Result<Option<u64>, String> {
    let file = data.open()?.1.clone();
    let look = tauri::async_runtime::spawn_blocking(move || backup::newest_in_second_place(&file));
    match tokio::time::timeout(LONGEST_LOOK, look).await {
        Ok(looked) => looked.map_err(|e| e.to_string())?,
        Err(_) => Err("That folder didn't answer.".into()),
    }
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
    backup::restore(db, file, &name)
}

/// Erases the data and its copies. Says what couldn't be removed once the data was gone.
#[tauri::command(async)]
fn data_erase(data: State<'_, Data>, second_too: bool) -> Result<Option<String>, String> {
    let (db, file) = data.open()?;
    backup::erase(db, file, second_too)
}

#[tauri::command(async)]
fn backup_open(app: AppHandle, data: State<'_, Data>) -> Result<(), String> {
    let folder = backup::folder(&data.open()?.1)?;
    app.opener()
        .open_path(folder.display().to_string(), None::<&str>)
        .map_err(|e| format!("The folder didn't open: {e}"))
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

#[tauri::command(async)]
fn folder_look(path: PathBuf) -> Result<Folder, String> {
    folders::look(&path)
}

#[tauri::command(async)]
fn folder_commits(path: PathBuf, since: u64) -> Result<Vec<Commit>, String> {
    folders::commits(&path, since)
}

#[tauri::command(async)]
fn sessions_read(app: AppHandle, since: u64) -> Result<Vec<Mark>, String> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    sessions::read(&sessions::folder(&home), since)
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

/// Where a file by this name goes: beside any older one, with nothing in it that leads out of the folder.
fn free_path(folder: &Path, name: &str) -> Result<PathBuf, String> {
    let clean: String = name
        .chars()
        .filter(|c| c.is_alphanumeric() || " .-_".contains(*c))
        .collect();
    let clean = clean.trim_start_matches('.');
    if clean.trim().is_empty() {
        return Err("That file needs a name.".into());
    }
    let (stem, end) = match clean.rfind('.') {
        Some(at) => clean.split_at(at),
        None => (clean, ""),
    };
    (1..1000)
        .map(|n| {
            if n == 1 {
                clean.to_owned()
            } else {
                format!("{stem} {n}{end}")
            }
        })
        .map(|n| folder.join(n))
        .find(|p| !p.exists())
        .ok_or_else(|| "There are too many files by that name in Downloads.".into())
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
#[tauri::command]
fn file_save(app: AppHandle, name: String, bytes: Vec<u8>) -> Result<String, String> {
    let folder = downloads(&app)?;
    std::fs::create_dir_all(&folder).map_err(|e| format!("The file didn't save: {e}"))?;
    let path = free_path(&folder, &name)?;
    std::fs::write(&path, bytes).map_err(|e| format!("The file didn't save: {e}"))?;
    Ok(path.display().to_string())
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

fn open_data(app: &AppHandle) -> Result<(Db, PathBuf), String> {
    let folder = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&folder)
        .map_err(|e| format!("Your data folder couldn't be made: {e}"))?;
    let file = folder.join("trackitari.db");
    Ok((Db::open(&file)?, file))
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

fn start(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    tray(app.handle())?;
    let opened = open_data(app.handle());
    let file = opened.as_ref().ok().map(|(_, file)| file.clone());
    app.manage(Data(opened));
    // Without the data nothing can run, but the window can still say what is wrong.
    let Some(file) = file else { return Ok(()) };
    // A sleeping computer catches up at the first tick.
    let handle = app.handle().clone();
    let mut second = Beside::default();
    tauri::async_runtime::spawn(async move {
        loop {
            daily_copy(&handle, &file, &mut second);
            let _ = handle.emit("tick", ());
            tokio::time::sleep(Duration::from_secs(300)).await;
        }
    });
    Ok(())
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
                    .is_none_or(|data| data.0.is_err())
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
        .run(tauri::generate_context!());
    if let Err(error) = built {
        eprintln!("Trackitari couldn't start: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::channel;

    #[test]
    fn a_saved_file_stays_in_its_folder_and_never_takes_the_place_of_another() {
        let folder = tempfile::tempdir().unwrap();
        let saved = |name: &str| {
            let path = free_path(folder.path(), name).unwrap();
            std::fs::write(&path, "x").unwrap();
            path.strip_prefix(folder.path())
                .unwrap()
                .display()
                .to_string()
        };
        assert_eq!(saved("Receipt.pdf"), "Receipt.pdf");
        assert_eq!(saved("Receipt.pdf"), "Receipt 2.pdf");
        assert_eq!(saved("LICENSE"), "LICENSE");
        assert_eq!(saved("LICENSE"), "LICENSE 2");
        assert_eq!(saved("../../out:side.pdf"), "outside.pdf");
        assert!(free_path(folder.path(), "..").is_err());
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
