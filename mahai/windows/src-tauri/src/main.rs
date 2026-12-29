// MahAi for Windows: the same page as on the iPhone, in a window of its own that stays by the clock.
// This side adds what a page can't do: Windows notifications, starting with Windows, and Office (office.rs, com.rs).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod com;
mod office;
mod vault;
mod web;

use serde_json::Value;
use std::{sync::mpsc, thread, time::Duration};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;

type Ask = (String, Value, mpsc::Sender<Result<Value, String>>);
struct Office(std::sync::Mutex<mpsc::Sender<Ask>>);

fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[tauri::command]
async fn office(what: String, args: Value, line: State<'_, Office>) -> Result<Value, String> {
    let (tell, hear) = mpsc::channel();
    line.0.lock().map_err(|_| "Office can't be reached just now.")?.send((what, args, tell)).map_err(|_| "Office can't be reached just now.")?;
    tauri::async_runtime::spawn_blocking(move || hear.recv_timeout(Duration::from_secs(120)).unwrap_or_else(|_| Err("Office did not answer. It may be waiting for you in a window of its own.".into())))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn open_page(app: AppHandle, url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Not a web address".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
async fn web_post(url: String, headers: Value, body: Option<String>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || web::ask(&url, &headers, body)).await.map_err(|e| e.to_string())?
}

// Text files a plugin made, after the user's yes. They go to Documents, MahAi files, and never over an older one.
#[tauri::command]
fn keep_files(app: AppHandle, files: Value) -> Result<Value, String> {
    let folder = office::documents()?.join("MahAi files");
    std::fs::create_dir_all(&folder).map_err(|e| format!("The folder could not be made: {e}"))?;
    let (mut names, mut last) = (vec![], None);
    for f in files.as_array().into_iter().flatten() {
        let clean: String = f["name"].as_str().unwrap_or("").chars().map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { ' ' } else { c }).collect();
        let stem = clean.trim().strip_suffix(".csv").ok_or("MahAi saves only .csv files.")?.trim_matches(|c| c == '.' || c == ' ').to_string();
        if stem.is_empty() { return Err("The file has no name.".into()); }
        let path = (1..).map(|n| folder.join(if n == 1 { format!("{stem}.csv") } else { format!("{stem} ({n}).csv") })).find(|p| !p.exists()).ok_or("The file could not be saved.")?;
        std::fs::write(&path, f["text"].as_str().unwrap_or("")).map_err(|e| format!("The file could not be saved: {e}"))?;
        names.push(path.file_name().unwrap_or_default().to_string_lossy().into_owned());
        last = Some(path);
    }
    if let Some(path) = last { let _ = app.opener().reveal_item_in_dir(path); }
    Ok(serde_json::json!({ "folder": "Documents, MahAi files", "names": names }))
}

#[tauri::command]
fn seal(text: String) -> Result<String, String> { vault::seal(&text) }
#[tauri::command]
fn unseal(sealed: String) -> Result<String, String> { vault::unseal(&sealed) }

#[tauri::command]
fn notify(app: AppHandle, title: String, body: String) -> Result<(), String> {
    use tauri_winrt_notification::{Sound, Toast};
    // An installed app is known to Windows by its identifier; one that was only copied borrows a name that always exists.
    let make = |id: &str| {
        let app = app.clone();
        Toast::new(id).title(&title).text1(&body).sound(Some(Sound::Reminder)).on_activated(move |_| { show(&app); Ok(()) }).show()
    };
    make(&app.config().identifier).or_else(|_| make(Toast::POWERSHELL_APP_ID)).map_err(|e| e.to_string())
}

#[tauri::command]
fn autostart(app: AppHandle, on: Option<bool>) -> Result<bool, String> {
    let line = app.autolaunch();
    match on {
        Some(true) => line.enable().map_err(|e| e.to_string())?,
        Some(false) => line.disable().map_err(|e| e.to_string())?,
        None => {}
    }
    line.is_enabled().map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--quiet"])))
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![office, open_page, web_post, keep_files, seal, unseal, notify, autostart])
        .setup(|app| {
            let (send, receive) = mpsc::channel::<Ask>();
            thread::spawn(move || { // Office wants to be spoken to from one thread
                com::start();
                for (what, args, tell) in receive {
                    let _ = tell.send(office::act(&what, &args));
                }
            });
            app.manage(Office(std::sync::Mutex::new(send)));

            #[allow(unused_mut)]
            let mut window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("MahAi").inner_size(1080.0, 760.0).min_inner_size(380.0, 480.0).disable_drag_drop_handler()
                .visible(!std::env::args().any(|a| a == "--quiet"))
                .on_navigation(|url| url.host_str() == Some("tauri.localhost") || url.scheme() == "tauri"); // web pages open in the browser
            if let Ok(port) = std::env::var("MAHAI_DEBUG_PORT") { // only for the automatic checks
                if port.parse::<u16>().is_ok() {
                    window = window.additional_browser_args(&format!("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={port}"));
                }
            }
            window.build()?;

            let menu = Menu::with_items(app, &[&MenuItem::with_id(app, "open", "Open MahAi", true, None::<&str>)?, &MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?])?;
            TrayIconBuilder::with_id("tray").tooltip("MahAi").icon(app.default_window_icon().ok_or("no icon")?.clone()).menu(&menu).show_menu_on_left_click(false)
                .on_menu_event(|app, e| if e.id() == "quit" { app.exit(0) } else { show(app) })
                .on_tray_icon_event(|tray, e| if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e { show(tray.app_handle()) })
                .build(app)?;

            // A hidden page's own clock runs slowly, so the time comes from here.
            let app = app.handle().clone();
            thread::spawn(move || loop {
                thread::sleep(Duration::from_secs(10));
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.eval("window.mahaiTick?.()");
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| if let WindowEvent::CloseRequested { api, .. } = event { // closing leaves her by the clock
            api.prevent_close();
            let _ = window.hide();
        })
        .run(tauri::generate_context!())
        .expect("MahAi could not start");
}
