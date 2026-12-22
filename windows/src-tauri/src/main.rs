// Quill for Windows: the app around the page. Windows, menus, files, settings,
// and the few web requests the page can't make itself (Google Docs, Gemini).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::menu::{CheckMenuItem, CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;

const OPEN_EXTS: [&str; 9] = ["docx", "doc", "rtf", "odt", "txt", "md", "markdown", "html", "htm"];
const PAGE_FORMATS: [&str; 4] = ["A4", "A5", "US Letter", "US Legal"];
const KEY_PAGE: &str = "https://aistudio.google.com/apikey";

#[derive(Default, Clone, Serialize, Deserialize)]
struct DocInfo {
    path: Option<String>,
    name: String,
    dirty: bool,
    blank: bool,
    closing: bool,
    page: String,
    zoom: f64,
}

#[derive(Clone, Serialize, Deserialize)]
struct Pending {
    path: Option<String>,
    name: String,
    ext: String,
    dirty: bool,
    google: bool,
}

#[derive(Default)]
struct AppState {
    docs: Mutex<HashMap<String, DocInfo>>,
    pending: Mutex<HashMap<String, Pending>>,
    bytes: Mutex<HashMap<String, Vec<u8>>>,
    settings: Mutex<Value>,
    counter: Mutex<u32>,
    checks: Mutex<HashMap<String, CheckMenuItem<Wry>>>,
}

// ---------------------------------------------------------------- settings

fn default_settings() -> Value {
    json!({ "pageFormat": "A4", "zoom": 1.0, "aiAuto": true, "styleOn": false, "geminiModel": null,
            "spell": true, "toolbarAlways": false, "key": "" })
}

fn settings_file(app: &AppHandle) -> PathBuf {
    if let Ok(dir) = std::env::var("QUILL_USER_DATA") {
        return PathBuf::from(dir).join("settings.json");
    }
    app.path().app_config_dir().unwrap_or_else(|_| PathBuf::from(".")).join("settings.json")
}

fn load_settings(app: &AppHandle) -> Value {
    let mut s = default_settings();
    if let Ok(text) = fs::read_to_string(settings_file(app)) {
        if let Ok(Value::Object(saved)) = serde_json::from_str::<Value>(&text) {
            for (k, v) in saved {
                s[k] = v;
            }
        }
    }
    s
}

fn save_settings(app: &AppHandle, s: &Value) {
    let f = settings_file(app);
    if let Some(dir) = f.parent() {
        let _ = fs::create_dir_all(dir);
    }
    let _ = fs::write(f, serde_json::to_string_pretty(s).unwrap_or_default());
}

fn public_settings(s: &Value) -> Value {
    let mut p = s.clone();
    let has_key = s["key"].as_str().map(|k| !k.is_empty()).unwrap_or(false);
    if let Some(o) = p.as_object_mut() {
        o.remove("key");
        o.insert("hasKey".into(), json!(has_key));
    }
    p
}

fn broadcast_settings(app: &AppHandle) {
    let p = { public_settings(&app.state::<AppState>().settings.lock().unwrap()) };
    let _ = app.emit("settings", p);
    sync_checks(app);
}

// ---------------------------------------------------------------- windows

fn focused_label(app: &AppHandle) -> Option<String> {
    let wins = app.webview_windows();
    for (label, w) in wins.iter() {
        if w.is_focused().unwrap_or(false) {
            return Some(label.clone());
        }
    }
    wins.keys().next().cloned()
}

fn update_title(app: &AppHandle, label: &str) {
    let info = { app.state::<AppState>().docs.lock().unwrap().get(label).cloned() };
    if let (Some(info), Some(w)) = (info, app.get_webview_window(label)) {
        let _ = w.set_title(&format!("{}{} - Quill", if info.dirty { "*" } else { "" }, info.name));
    }
}

fn new_window(app: &AppHandle, pending: Option<Pending>, bytes: Option<Vec<u8>>) -> Result<String, String> {
    let state = app.state::<AppState>();
    let n = {
        let mut c = state.counter.lock().unwrap();
        *c += 1;
        *c
    };
    let label = format!("doc-{}", n);
    let name = if n == 1 { "Untitled".to_string() } else { format!("Untitled {}", n) };
    let (page, zoom) = {
        let s = state.settings.lock().unwrap();
        (s["pageFormat"].as_str().unwrap_or("A4").to_string(), s["zoom"].as_f64().unwrap_or(1.0))
    };
    state.docs.lock().unwrap().insert(label.clone(), DocInfo { path: None, name: name.clone(), dirty: false, blank: pending.is_none(), closing: false, page, zoom });
    if let Some(p) = pending {
        state.pending.lock().unwrap().insert(label.clone(), p);
    }
    if let Some(b) = bytes {
        state.bytes.lock().unwrap().insert(label.clone(), b);
    }
    let mut builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title(format!("{} - Quill", name))
        .inner_size(1060.0, 900.0)
        .min_inner_size(480.0, 360.0)
        .menu(build_menu(app).map_err(|e| e.to_string())?);
    if n == 1 {
        builder = builder.center();
    }
    // Only for the automatic checks: lets them reach the page through WebView2's debugging port.
    if std::env::var("QUILL_TEST").is_ok() {
        if let Ok(port) = std::env::var("QUILL_DEBUG_PORT") {
            if port.chars().all(|c| c.is_ascii_digit()) && !port.is_empty() {
                builder = builder.additional_browser_args(&format!(
                    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={}",
                    port
                ));
            }
        }
    }
    builder.build().map_err(|e| e.to_string())?;
    Ok(label)
}

// Put a document in the window it came from if that one is empty, else in a new window.
fn deliver(app: &AppHandle, pending: Pending, bytes: Option<Vec<u8>>, from: Option<String>) -> Result<(), String> {
    let state = app.state::<AppState>();
    let from = from.or_else(|| focused_label(app));
    let reuse = from.and_then(|l| {
        let docs = state.docs.lock().unwrap();
        let busy = state.pending.lock().unwrap().contains_key(&l);
        docs.get(&l).filter(|d| d.blank && !d.dirty && d.path.is_none() && !busy).map(|_| l.clone())
    });
    match reuse {
        Some(label) => {
            if let Some(b) = bytes {
                state.bytes.lock().unwrap().insert(label.clone(), b);
            }
            if let Some(d) = state.docs.lock().unwrap().get_mut(&label) {
                d.blank = false;
            }
            app.emit_to(label.as_str(), "load-doc", pending).map_err(|e| e.to_string())?;
            if let Some(w) = app.get_webview_window(&label) {
                let _ = w.set_focus();
            }
            Ok(())
        }
        None => new_window(app, Some(pending), bytes).map(|_| ()),
    }
}

fn open_path_impl(app: &AppHandle, path: &str, from: Option<String>) -> Result<(), String> {
    let p = PathBuf::from(path);
    let full = fs::canonicalize(&p).unwrap_or(p.clone());
    let full_s = full.to_string_lossy().trim_start_matches(r"\\?\").to_string();
    {
        let docs = app.state::<AppState>().docs.lock().unwrap().clone();
        for (label, d) in docs {
            if d.path.as_deref().map(|x| x.eq_ignore_ascii_case(&full_s)).unwrap_or(false) {
                if let Some(w) = app.get_webview_window(&label) {
                    let _ = w.set_focus();
                }
                return Ok(());
            }
        }
    }
    if !full.is_file() {
        return Err(format!("{} wasn't found.", full_s));
    }
    let ext = full.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let name = full.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    deliver(app, Pending { path: Some(full_s), name, ext, dirty: false, google: false }, None, from)
}

fn openable(p: &str) -> bool {
    let ext = Path::new(p).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    OPEN_EXTS.contains(&ext.as_str()) && Path::new(p).is_file()
}

// ---------------------------------------------------------------- menus

fn item(app: &AppHandle, id: &str, text: &str) -> tauri::Result<tauri::menu::MenuItem<Wry>> {
    MenuItemBuilder::with_id(id, text).build(app)
}

fn check(app: &AppHandle, id: &str, text: &str) -> tauri::Result<CheckMenuItem<Wry>> {
    let c = CheckMenuItemBuilder::with_id(id, text).build(app)?;
    app.state::<AppState>().checks.lock().unwrap().insert(format!("{}#{}", id, c.id().as_ref()), c.clone());
    Ok(c)
}

// Shortcut keys are shown after a tab; the page itself handles the keys.
fn build_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<Wry>> {
    let sep = || PredefinedMenuItem::separator(app);
    let file = SubmenuBuilder::new(app, "&File")
        .item(&item(app, "new", "&New\tCtrl+N")?)
        .item(&item(app, "open", "&Open\u{2026}\tCtrl+O")?)
        .item(&item(app, "google-doc", "Open &Google Doc\u{2026}\tCtrl+Shift+O")?)
        .item(&sep()?)
        .item(&item(app, "save", "&Save\tCtrl+S")?)
        .item(&item(app, "save-as", "Save &As\u{2026}\tCtrl+Shift+S")?)
        .item(&sep()?)
        .item(&item(app, "print", "&Print\u{2026}\tCtrl+P")?)
        .item(&sep()?)
        .item(&item(app, "close", "&Close\tCtrl+W")?)
        .item(&item(app, "exit", "E&xit")?)
        .build()?;
    let ai = SubmenuBuilder::new(app, "AI Pr&oofreader")
        .item(&check(app, "ai-toggle", "Check Sentences as I Type")?)
        .item(&check(app, "ai-style", "Suggest Smoother Sentences (free Gemini key)")?)
        .item(&item(app, "ai-all", "Proofread Whole Document\tF7")?)
        .item(&item(app, "ai-next", "Next Suggestion\tF8")?)
        .item(&sep()?)
        .item(&item(app, "ai-key", "Set Up Free AI Key\u{2026}")?)
        .build()?;
    let edit = SubmenuBuilder::new(app, "&Edit")
        .item(&item(app, "undo", "&Undo\tCtrl+Z")?)
        .item(&item(app, "redo", "&Redo\tCtrl+Y")?)
        .item(&sep()?)
        .item(&item(app, "cut", "Cu&t\tCtrl+X")?)
        .item(&item(app, "copy", "&Copy\tCtrl+C")?)
        .item(&item(app, "paste", "&Paste\tCtrl+V")?)
        .item(&item(app, "paste-plain", "Paste as Plain Te&xt\tCtrl+Shift+V")?)
        .item(&item(app, "select-all", "Select &All\tCtrl+A")?)
        .item(&sep()?)
        .item(&item(app, "find", "&Find\u{2026}\tCtrl+F")?)
        .item(&item(app, "replace", "R&eplace\u{2026}\tCtrl+H")?)
        .item(&item(app, "find-next", "Find &Next\tF3")?)
        .item(&item(app, "find-prev", "Find Pre&vious\tShift+F3")?)
        .item(&sep()?)
        .item(&check(app, "spell", "Check &Spelling as You Type")?)
        .item(&ai)
        .build()?;
    let format = SubmenuBuilder::new(app, "F&ormat")
        .item(&item(app, "style-normal", "&Normal Text\tCtrl+Shift+N")?)
        .item(&item(app, "style-title", "&Title\tCtrl+Shift+T")?)
        .item(&item(app, "style-heading", "&Heading\tCtrl+Shift+H")?)
        .item(&sep()?)
        .item(&item(app, "font", "&Font\u{2026}")?)
        .item(&item(app, "color", "Text &Color\u{2026}")?)
        .item(&item(app, "highlight", "Highlight Colo&r\u{2026}")?)
        .item(&sep()?)
        .item(&item(app, "bold", "&Bold\tCtrl+B")?)
        .item(&item(app, "italic", "&Italic\tCtrl+I")?)
        .item(&item(app, "underline", "&Underline\tCtrl+U")?)
        .item(&item(app, "strike", "&Strikethrough")?)
        .item(&sep()?)
        .item(&item(app, "bigger", "Bi&gger\tCtrl+]")?)
        .item(&item(app, "smaller", "S&maller\tCtrl+[")?)
        .item(&sep()?)
        .item(&item(app, "align-left", "Align &Left\tCtrl+L")?)
        .item(&item(app, "align-center", "C&enter\tCtrl+E")?)
        .item(&item(app, "align-right", "Align &Right\tCtrl+R")?)
        .item(&item(app, "align-justify", "&Justify\tCtrl+J")?)
        .item(&sep()?)
        .item(&item(app, "list-ul", "Bulleted List")?)
        .item(&item(app, "list-ol", "Numbered List")?)
        .item(&sep()?)
        .item(&item(app, "clear-format", "Clear Formatting\tCtrl+Space")?)
        .build()?;
    let mut view = SubmenuBuilder::new(app, "&View");
    for f in PAGE_FORMATS {
        view = view.item(&check(app, &format!("page:{}", f), &format!("{} Page", f))?);
    }
    view = view.item(&sep()?).item(&check(app, "page:none", "No Page View")?).item(&sep()?);
    for z in [75, 100, 125, 150, 200] {
        view = view.item(&item(app, &format!("zoom:{}", z), &format!("Zoom {}%", z))?);
    }
    let view = view
        .item(&item(app, "zoom-in", "Zoom In\tCtrl+=")?)
        .item(&item(app, "zoom-out", "Zoom Out\tCtrl+-")?)
        .item(&item(app, "zoom-reset", "Actual Size\tCtrl+0")?)
        .item(&sep()?)
        .item(&check(app, "toolbar-always", "Always Show Toolbar")?)
        .build()?;
    let help = SubmenuBuilder::new(app, "&Help")
        .item(&item(app, "key-page", "Get a Free AI Key (opens Google AI Studio)")?)
        .item(&sep()?)
        .item(&item(app, "about", "About Quill")?)
        .build()?;
    let menu = MenuBuilder::new(app).items(&[&file, &edit, &format, &view, &help]).build()?;
    Ok(menu)
}

// Tick the right items for the window in front and the settings.
fn sync_checks(app: &AppHandle) {
    let state = app.state::<AppState>();
    let s = state.settings.lock().unwrap().clone();
    let page = focused_label(app)
        .and_then(|l| state.docs.lock().unwrap().get(&l).map(|d| d.page.clone()))
        .unwrap_or_else(|| s["pageFormat"].as_str().unwrap_or("A4").to_string());
    let checks = state.checks.lock().unwrap();
    for (key, c) in checks.iter() {
        let id = key.split('#').next().unwrap_or("");
        let on = match id {
            "ai-toggle" => s["aiAuto"].as_bool().unwrap_or(true),
            "ai-style" => s["styleOn"].as_bool().unwrap_or(false),
            "spell" => s["spell"].as_bool().unwrap_or(true),
            "toolbar-always" => s["toolbarAlways"].as_bool().unwrap_or(false),
            x if x.starts_with("page:") => x[5..] == page,
            _ => false,
        };
        let _ = c.set_checked(on);
    }
}

fn send_command(app: &AppHandle, cmd: &str, arg: Value) {
    if let Some(label) = focused_label(app) {
        let _ = app.emit_to(label.as_str(), "command", json!({ "cmd": cmd, "arg": arg }));
    }
}

fn on_menu(app: &AppHandle, id: &str) {
    match id {
        "new" => {
            let app2 = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = new_window(&app2, None, None);
            });
        }
        "close" => {
            if let Some(w) = focused_label(app).and_then(|l| app.get_webview_window(&l)) {
                let _ = w.close();
            }
        }
        "exit" => {
            for w in app.webview_windows().values() {
                let _ = w.close();
            }
        }
        "key-page" => {
            let _ = app.opener().open_url(KEY_PAGE, None::<&str>);
        }
        "spell" | "toolbar-always" => {
            let key = if id == "spell" { "spell" } else { "toolbarAlways" };
            {
                let state = app.state::<AppState>();
                let mut s = state.settings.lock().unwrap();
                let now = !s[key].as_bool().unwrap_or(id == "spell");
                s[key] = json!(now);
                save_settings(app, &s);
            }
            broadcast_settings(app);
        }
        x if x.starts_with("page:") => send_command(app, "page", json!(&x[5..])),
        x if x.starts_with("zoom:") => {
            let z: f64 = x[5..].parse().unwrap_or(100.0);
            send_command(app, "zoom", json!(z / 100.0));
        }
        other => {
            send_command(app, other, Value::Null);
            // the page decides (it may need a key first), then the ticks follow the settings
            sync_checks(app);
        }
    }
}

// ---------------------------------------------------------------- commands from the page

#[tauri::command]
fn ready(window: WebviewWindow, app: AppHandle) -> Value {
    let state = app.state::<AppState>();
    let label = window.label().to_string();
    let doc = state.pending.lock().unwrap().remove(&label);
    let info = state.docs.lock().unwrap().get(&label).cloned().unwrap_or_default();
    let s = state.settings.lock().unwrap().clone();
    sync_checks(&app);
    json!({ "settings": public_settings(&s), "name": info.name, "pageFormat": info.page, "zoom": info.zoom,
            "doc": doc, "testing": std::env::var("QUILL_TEST").is_ok(),
            "geminiUrl": std::env::var("QUILL_GEMINI_URL").ok() })
}

#[tauri::command]
fn take_bytes(window: WebviewWindow, app: AppHandle) -> tauri::ipc::Response {
    let b = app.state::<AppState>().bytes.lock().unwrap().remove(window.label()).unwrap_or_default();
    tauri::ipc::Response::new(b)
}

#[tauri::command]
fn read_file(path: String) -> Result<tauri::ipc::Response, String> {
    fs::read(&path).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

#[tauri::command]
fn write_file(request: tauri::ipc::Request<'_>) -> Value {
    let path = match request.headers().get("path").and_then(|v| v.to_str().ok()) {
        Some(p) => percent_decode(p),
        None => return json!({ "ok": false, "error": "no file name" }),
    };
    let data: &[u8] = match request.body() {
        tauri::ipc::InvokeBody::Raw(d) => d,
        _ => return json!({ "ok": false, "error": "nothing to save" }),
    };
    let tmp = format!("{}.quill-saving", path);
    let res = fs::write(&tmp, data).and_then(|_| fs::rename(&tmp, &path));
    match res {
        Ok(_) => {
            let p = Path::new(&path);
            json!({ "ok": true, "path": path, "name": p.file_name().map(|n| n.to_string_lossy().to_string()),
                    "dir": p.parent().map(|d| d.to_string_lossy().to_string()) })
        }
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            json!({ "ok": false, "error": e.to_string() })
        }
    }
}

#[derive(Deserialize)]
struct DocState {
    dirty: bool,
    blank: bool,
    name: String,
    path: Option<String>,
}

#[tauri::command]
fn doc_state(window: WebviewWindow, app: AppHandle, state: DocState) {
    let label = window.label().to_string();
    {
        let st = app.state::<AppState>();
        let mut docs = st.docs.lock().unwrap();
        let d = docs.entry(label.clone()).or_default();
        d.dirty = state.dirty;
        d.blank = state.blank;
        d.name = state.name;
        d.path = state.path;
    }
    update_title(&app, &label);
}

#[tauri::command]
fn view_state(window: WebviewWindow, app: AppHandle, page: String, zoom: f64) {
    {
        let st = app.state::<AppState>();
        let mut docs = st.docs.lock().unwrap();
        let d = docs.entry(window.label().to_string()).or_default();
        d.page = page;
        d.zoom = zoom;
    }
    sync_checks(&app);
}

#[tauri::command]
fn set_setting(app: AppHandle, key: String, value: Value) {
    if !["aiAuto", "styleOn", "geminiModel", "pageFormat", "zoom", "spell", "toolbarAlways"].contains(&key.as_str()) {
        return;
    }
    {
        let st = app.state::<AppState>();
        let mut s = st.settings.lock().unwrap();
        s[key.as_str()] = value;
        save_settings(&app, &s);
    }
    broadcast_settings(&app);
}

#[tauri::command]
fn get_key(app: AppHandle) -> String {
    app.state::<AppState>().settings.lock().unwrap()["key"].as_str().unwrap_or("").to_string()
}

#[tauri::command]
fn set_key(app: AppHandle, key: String) -> bool {
    let k: String = key.split_whitespace().collect();
    {
        let st = app.state::<AppState>();
        let mut s = st.settings.lock().unwrap();
        s["key"] = json!(k);
        save_settings(&app, &s);
    }
    broadcast_settings(&app);
    !k.is_empty()
}

#[tauri::command]
async fn new_doc_window(app: AppHandle) -> Result<(), String> {
    new_window(&app, None, None).map(|_| ())
}

#[tauri::command]
async fn open_path(window: WebviewWindow, app: AppHandle, path: String) -> Result<(), String> {
    open_path_impl(&app, &path, Some(window.label().to_string()))
}

#[tauri::command]
fn request_close(window: WebviewWindow) {
    let _ = window.close();
}

#[tauri::command]
fn close_now(window: WebviewWindow, app: AppHandle) {
    if let Some(d) = app.state::<AppState>().docs.lock().unwrap().get_mut(window.label()) {
        d.closing = true;
    }
    let _ = window.destroy();
}

#[tauri::command]
fn open_link(app: AppHandle, url: String) {
    if url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:") {
        let _ = app.opener().open_url(url, None::<&str>);
    }
}

#[tauri::command]
fn clipboard_text(app: AppHandle) -> String {
    app.clipboard().read_text().unwrap_or_default()
}

#[tauri::command]
fn gector_dir(app: AppHandle) -> Option<String> {
    if let Ok(d) = std::env::var("QUILL_GECTOR_DIR") {
        return Some(d);
    }
    let dir = app.path().resource_dir().ok()?.join("gector");
    if dir.join("gector.onnx").is_file() {
        Some(dir.to_string_lossy().trim_start_matches(r"\\?\").to_string())
    } else {
        None
    }
}

fn gemini_allowed(url: &str) -> bool {
    if url.starts_with("https://generativelanguage.googleapis.com/") {
        return true;
    }
    match std::env::var("QUILL_GEMINI_URL") {
        Ok(test) if !test.is_empty() => {
            let base: String = test.split("%s").next().unwrap_or("").to_string();
            !base.is_empty() && url.starts_with(&base)
        }
        _ => false,
    }
}

#[tauri::command]
async fn http_post(url: String, headers: HashMap<String, String>, body: String) -> Value {
    if !gemini_allowed(&url) {
        return json!({ "status": 0, "text": "This address isn't allowed." });
    }
    let client = reqwest::Client::new();
    let mut req = client.post(&url).timeout(std::time::Duration::from_secs(45)).body(body);
    for (k, v) in headers {
        req = req.header(k, v);
    }
    match req.send().await {
        Ok(res) => {
            let status = res.status().as_u16();
            let text = res.text().await.unwrap_or_default();
            json!({ "status": status, "text": text })
        }
        Err(e) => json!({ "status": 0, "text": e.to_string() }),
    }
}

fn google_doc_id(text: &str) -> Option<String> {
    let t = text.trim();
    let ok = |c: char| c.is_ascii_alphanumeric() || c == '_' || c == '-';
    if let Some(i) = t.find("/document/") {
        let mut rest = &t[i + "/document/".len()..];
        if rest.starts_with("u/") {
            if let Some(j) = rest[2..].find('/') {
                rest = &rest[2 + j + 1..];
            }
        }
        if let Some(r) = rest.strip_prefix("d/") {
            let id: String = r.chars().take_while(|c| ok(*c)).collect();
            if id.len() >= 20 {
                return Some(id);
            }
        }
        return None;
    }
    if t.len() >= 20 && t.chars().all(ok) {
        return Some(t.to_string());
    }
    None
}

#[tauri::command]
async fn google_doc(window: WebviewWindow, app: AppHandle, link: String) -> String {
    let id = match google_doc_id(&link) {
        Some(id) => id,
        None => return "link".into(),
    };
    let url = format!("https://docs.google.com/document/d/{}/export?format=docx", id);
    let bytes = match reqwest::get(&url).await {
        Ok(r) => match r.bytes().await {
            Ok(b) => b.to_vec(),
            Err(_) => return "offline".into(),
        },
        Err(_) => return "offline".into(),
    };
    if bytes.len() < 2 || &bytes[0..2] != b"PK" {
        return "private".into();
    }
    let p = Pending { path: None, name: "Google Doc".into(), ext: "docx".into(), dirty: true, google: true };
    match deliver(&app, p, Some(bytes), Some(window.label().to_string())) {
        Ok(_) => "ok".into(),
        Err(e) => e,
    }
}

#[tauri::command]
fn fonts() -> Vec<String> {
    static CACHE: OnceLock<Vec<String>> = OnceLock::new();
    CACHE.get_or_init(read_fonts).clone()
}

#[cfg(windows)]
fn read_fonts() -> Vec<String> {
    use std::os::windows::process::CommandExt;
    let mut names = std::collections::BTreeSet::new();
    for key in [r"HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts", r"HKCU\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts"] {
        let out = std::process::Command::new("reg").args(["query", key]).creation_flags(0x0800_0000).output();
        let Ok(out) = out else { continue };
        let text = String::from_utf8_lossy(&out.stdout).to_string();
        for line in text.lines() {
            let Some(rest) = line.strip_prefix("    ") else { continue };
            let Some(pos) = rest.find("    REG_") else { continue };
            let mut name = rest[..pos].trim().to_string();
            if let Some(i) = name.find(" (") {
                name.truncate(i);
            }
            for part in name.split('&') {
                let mut n = part.trim().to_string();
                for _ in 0..3 {
                    for suffix in [" Bold Italic", " Bold Oblique", " Semibold Italic", " Light Italic", " Black Italic", " Medium Italic",
                        " Bold", " Italic", " Oblique", " Light", " Semibold", " SemiBold", " Black", " Medium", " Regular", " Condensed",
                        " Semilight", " SemiLight", " ExtraLight", " Extra Light", " ExtraBold", " Heavy", " Thin"] {
                        if n.ends_with(suffix) {
                            n.truncate(n.len() - suffix.len());
                        }
                    }
                }
                let n = n.trim().to_string();
                if !n.is_empty() && !n.starts_with('@') && n.len() < 48 {
                    names.insert(n);
                }
            }
        }
    }
    names.into_iter().collect()
}

#[cfg(not(windows))]
fn read_fonts() -> Vec<String> {
    Vec::new()
}

// ---------------------------------------------------------------- the app

fn files_from(args: &[String], cwd: Option<&str>) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .map(|a| match cwd {
            Some(c) if Path::new(a).is_relative() => Path::new(c).join(a).to_string_lossy().to_string(),
            _ => a.clone(),
        })
        .filter(|a| openable(a))
        .collect()
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            let files = files_from(&argv, Some(&cwd));
            if files.is_empty() {
                let _ = new_window(app, None, None);
            }
            for f in files {
                let _ = open_path_impl(app, &f, None);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            ready, take_bytes, read_file, write_file, doc_state, view_state, set_setting, get_key, set_key,
            new_doc_window, open_path, request_close, close_now, open_link, clipboard_text, gector_dir,
            http_post, google_doc, fonts
        ])
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()))
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                let app = window.app_handle();
                let label = window.label().to_string();
                let ask = {
                    let st = app.state::<AppState>();
                    let docs = st.docs.lock().unwrap();
                    docs.get(&label).map(|d| d.dirty && !d.closing).unwrap_or(false)
                };
                if ask {
                    api.prevent_close();
                    let _ = app.emit_to(label.as_str(), "command", json!({ "cmd": "close-request", "arg": null }));
                }
            }
            WindowEvent::Destroyed => {
                let app = window.app_handle();
                let st = app.state::<AppState>();
                st.docs.lock().unwrap().remove(window.label());
                st.pending.lock().unwrap().remove(window.label());
                st.bytes.lock().unwrap().remove(window.label());
            }
            WindowEvent::Focused(true) => sync_checks(window.app_handle()),
            _ => {}
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let s = load_settings(&handle);
            *app.state::<AppState>().settings.lock().unwrap() = s;
            let args: Vec<String> = std::env::args().collect();
            let files = files_from(&args, None);
            if files.is_empty() {
                new_window(&handle, None, None).map_err(|e| Box::<dyn std::error::Error>::from(e))?;
            } else {
                for f in files {
                    let _ = open_path_impl(&handle, &f, None);
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Quill couldn't start");
}
