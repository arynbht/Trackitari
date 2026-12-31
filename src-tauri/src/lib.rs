//! The part of Trackitari that isn't a screen: the data file, its backups, the tray and the clock.

mod backup;
mod db;

use backup::Backup;
use db::{Db, Statement};
use serde_json::Value;
use std::path::PathBuf;
use std::time::{Duration, SystemTime};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};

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

fn start(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    tray(app.handle())?;
    let opened = open_data(app.handle());
    let file = opened.as_ref().ok().map(|(_, file)| file.clone());
    app.manage(Data(opened));
    // Without the data nothing can run, but the window can still say what is wrong.
    let Some(file) = file else { return Ok(()) };
    // A sleeping computer catches up at the first tick.
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        loop {
            if let Err(problem) = backup::daily(&file, SystemTime::now()) {
                let _ = handle.emit("backup-failed", problem);
            }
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
        .invoke_handler(tauri::generate_handler![db_run, db_start, backup_list])
        .run(tauri::generate_context!());
    if let Err(error) = built {
        eprintln!("Trackitari couldn't start: {error}");
        std::process::exit(1);
    }
}
