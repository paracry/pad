use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{Emitter, Manager, PhysicalPosition, PhysicalSize};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenPathsPayload { paths: Vec<String> }

#[derive(Default)]
struct LaunchState { paths: Mutex<Vec<String>> }

#[derive(Serialize)]
struct DirEntryInfo {
    name: String,
    path: String,
    kind: &'static str,
}

fn launch_paths_from_args<I, S>(args: I, cwd: Option<&str>) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let base = cwd.map(PathBuf::from).or_else(|| std::env::current_dir().ok());
    let mut paths = Vec::new();
    for (index, value) in args.into_iter().enumerate() {
        if index == 0 { continue; }
        let raw = value.as_ref().trim().trim_matches('"');
        if raw.is_empty() || raw.starts_with('-') { continue; }
        let candidate = PathBuf::from(raw);
        let absolute = if candidate.is_absolute() { candidate } else if let Some(base) = &base { base.join(candidate) } else { candidate };
        if absolute.is_file() || absolute.is_dir() {
            let normalized = clean_path(&absolute.canonicalize().unwrap_or(absolute));
            if !paths.iter().any(|item| item == &normalized) { paths.push(normalized); }
        }
    }
    paths
}

// canonicalize() on Windows returns "\\?\C:\..."; strip it so paths look normal.
fn clean_path(p: &Path) -> String {
    let s = p.to_string_lossy().to_string();
    s.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(s)
}

// ---------- Commands used by ashpad.js ----------

#[tauri::command]
fn get_launch_paths(state: tauri::State<LaunchState>) -> Result<Vec<String>, String> {
    let mut paths = state.paths.lock().map_err(|_| "Launch path state unavailable")?;
    Ok(std::mem::take(&mut *paths))
}

#[tauri::command]
fn pick_file() -> Option<String> {
    rfd::FileDialog::new().pick_file().map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
fn pick_folder() -> Option<String> {
    rfd::FileDialog::new().pick_folder().map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
fn pick_save_file(suggested_name: String) -> Option<String> {
    rfd::FileDialog::new()
        .set_file_name(&suggested_name)
        .save_file()
        .map(|p| p.to_string_lossy().to_string())
}

// Opens UTF-8 (with or without BOM), UTF-16 LE/BE, and old Windows (ANSI/1252) files.
// Saving always writes UTF-8.
#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    if bytes.contains(&0) && !looks_utf16(&bytes) {
        return Err("This looks like a binary file, not text.".into());
    }
    Ok(decode_text(&bytes))
}

fn looks_utf16(b: &[u8]) -> bool {
    b.starts_with(&[0xFF, 0xFE]) || b.starts_with(&[0xFE, 0xFF])
}

fn decode_text(b: &[u8]) -> String {
    if let Some(rest) = b.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(rest).into_owned();
    }
    if b.starts_with(&[0xFF, 0xFE]) {
        return encoding_rs::UTF_16LE.decode_without_bom_handling(&b[2..]).0.into_owned();
    }
    if b.starts_with(&[0xFE, 0xFF]) {
        return encoding_rs::UTF_16BE.decode_without_bom_handling(&b[2..]).0.into_owned();
    }
    match std::str::from_utf8(b) {
        Ok(s) => s.to_string(),
        Err(_) => encoding_rs::WINDOWS_1252.decode_without_bom_handling(b).0.into_owned(),
    }
}

#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    fs::write(path, contents).map_err(|e| e.to_string())
}

#[tauri::command]
fn is_dir(path: String) -> bool {
    Path::new(&path).is_dir()
}

// Explorer: read ONE folder level. Sub-folders are read only when expanded.
#[tauri::command]
fn list_dir(path: String) -> Result<Vec<DirEntryInfo>, String> {
    let mut out = Vec::new();
    for entry in fs::read_dir(&path).map_err(|e| e.to_string())? {
        let Ok(entry) = entry else { continue };
        let p = entry.path();
        let Ok(meta) = fs::metadata(&p) else { continue };
        out.push(DirEntryInfo {
            name: entry.file_name().to_string_lossy().to_string(),
            path: p.to_string_lossy().to_string(),
            kind: if meta.is_dir() { "directory" } else { "file" },
        });
    }
    Ok(out)
}

// Window placement rules:
// - First launch: 80% of the screen, centred.
// - Later launches: the saved size/position, but never bigger than the screen
//   and never off-screen (e.g. after a monitor was unplugged or resolution changed).
// - A saved maximized state is left alone.
fn place_main_window(window: &tauri::WebviewWindow, first_launch: bool) {
    if !first_launch && window.is_maximized().unwrap_or(false) { return; }

    // If the saved position is on a monitor that no longer exists, use the primary one.
    let on_screen_monitor = window.current_monitor().ok().flatten();
    let off_screen = on_screen_monitor.is_none();
    let monitor = match on_screen_monitor.or_else(|| window.primary_monitor().ok().flatten()) {
        Some(m) => m,
        None => return,
    };
    let screen = *monitor.size();
    let origin = *monitor.position();
    if screen.width == 0 || screen.height == 0 { return; }

    let center = |w: u32, h: u32| {
        let x = origin.x + (screen.width.saturating_sub(w) / 2) as i32;
        let y = origin.y + (screen.height.saturating_sub(h) / 2) as i32;
        PhysicalPosition::new(x, y)
    };

    if first_launch {
        let _ = window.unmaximize();
        let w = screen.width * 80 / 100;
        let h = screen.height * 80 / 100;
        let _ = window.set_size(PhysicalSize::new(w, h));
        let _ = window.set_position(center(w, h));
        return;
    }

    let size = match window.outer_size() { Ok(s) => s, Err(_) => return };
    // Leave room for the taskbar.
    let max_w = screen.width;
    let max_h = screen.height * 95 / 100;
    let too_big = size.width > max_w || size.height > max_h;
    let w = size.width.min(max_w);
    let h = size.height.min(max_h);

    // The title bar (top 40px) must be reachable, or the window can't be dragged or closed.
    let pos = window.outer_position().unwrap_or(origin);
    let title_hidden = pos.y < origin.y
        || pos.y > origin.y + screen.height as i32 - 80
        || pos.x + (w as i32) < origin.x + 120
        || pos.x > origin.x + screen.width as i32 - 120;

    if too_big { let _ = window.set_size(PhysicalSize::new(w, h)); }
    if too_big || off_screen || title_hidden { let _ = window.set_position(center(w, h)); }
}

fn has_saved_window_state(app: &tauri::App) -> bool {
    match app.path().app_config_dir() {
        Ok(dir) => dir.join(".window-state.json").exists() || dir.join("window-state.json").exists(),
        Err(_) => false,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup_paths = launch_paths_from_args(std::env::args(), None);

    tauri::Builder::default()
        // Keep single-instance first so a second launch hands its files to this window.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let paths = launch_paths_from_args(args, Some(&cwd));
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            if !paths.is_empty() {
                let _ = app.emit("ashpad-open-paths", OpenPathsPayload { paths });
            }
        }))
        // Remember window size/position/maximized.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .build(),
        )
        .manage(LaunchState { paths: Mutex::new(startup_paths) })
        .setup(|app| {
            let first_launch = !has_saved_window_state(app);
            if let Some(window) = app.get_webview_window("main") {
                place_main_window(&window, first_launch);
                let _ = window.show();
                let _ = window.set_focus();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_launch_paths,
            pick_file,
            pick_folder,
            pick_save_file,
            read_text_file,
            write_text_file,
            is_dir,
            list_dir
        ])
        .run(tauri::generate_context!())
        .expect("error while running ashPad");
}
