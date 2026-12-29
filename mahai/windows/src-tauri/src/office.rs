// What MahAi can do in Excel, Word, PowerPoint and classic Outlook. A fixed list: the page can ask for nothing else.
// Nothing here sends or deletes. Changes come only after the user has said yes on the page.
use crate::com::{date, day_as_here, day_number, installed, open, plain, running, words, Obj, Res};
use serde_json::{json, Value};
use std::{fs, path::{Path, PathBuf}};

const EXCEL: &str = "Excel.Application";
const WORD: &str = "Word.Application";
const SLIDES: &str = "PowerPoint.Application";
const OUTLOOK: &str = "Outlook.Application";
const MOST_CELLS: i64 = 400_000;

pub fn act(what: &str, a: &Value) -> Res<Value> {
    match what {
        "status" => Ok(status()),
        "excel_read" => excel_read(a),
        "excel_change" => excel_change(a),
        "excel_undo" => excel_undo(a),
        "word_read" => word_read(a),
        "word_change" => word_change(a),
        "slides_read" => slides_read(a),
        "slides_change" => slides_change(a),
        "mail_list" => mail_list(a),
        "mail_read" => mail_read(a),
        "mail_draft" => mail_draft(a),
        "calendar_read" => calendar_read(a),
        "calendar_add" => calendar_add(a),
        _ => Err("There is no such thing to do.".into()),
    }
}

fn s<'a>(a: &'a Value, name: &str) -> &'a str { a[name].as_str().unwrap_or("") }
fn list<'a>(a: &'a Value, name: &str) -> &'a [Value] { a[name].as_array().map(|v| v.as_slice()).unwrap_or(&[]) }
fn names(app: &Obj, kind: &str) -> Vec<String> {
    let Ok(all) = app.at(kind) else { return vec![] };
    (1..=all.number("Count").unwrap_or(0).min(30)).filter_map(|i| all.item(i as i32).ok()?.text("Name").ok()).collect()
}
fn status() -> Value {
    let one = |id: &str, kind: &str| { let app = running(id); json!({ "installed": installed(id), "running": app.is_some(), "open": app.map(|x| names(&x, kind)).unwrap_or_default() }) };
    json!({ "excel": one(EXCEL, "Workbooks"), "word": one(WORD, "Documents"), "powerpoint": one(SLIDES, "Presentations"), "outlook": { "installed": installed(OUTLOOK), "running": running(OUTLOOK).is_some() } })
}
// The document with this name, or the one in front.
fn document(app: &str, called: &str, kind: &str, front: &str, name: &str) -> Res<(Obj, Obj)> {
    if !installed(app) { return Err(format!("{called} is not installed on this PC.")); }
    let app = running(app).ok_or_else(|| format!("{called} is not open. Open the file there first."))?;
    let docs = app.at(kind)?;
    if !name.is_empty() {
        for i in 1..=docs.number("Count")? {
            let d = docs.item(i as i32)?;
            if d.text("Name")?.eq_ignore_ascii_case(name) { return Ok((app, d)); }
        }
        return Err(format!("\u{201c}{name}\u{201d} is not open in {called}. Open are: {}.", names(&app, kind).join(", ")));
    }
    let none = format!("No file is open in {called}. If one is there with a yellow bar on top, press Enable Editing first.");
    if docs.number("Count")? == 0 { return Err(none); }
    let d = app.maybe(front, vec![]).ok().flatten().ok_or(none)?;
    Ok((app, d))
}
// Copies of what was there before go to Documents, MahAi copies.
pub fn documents() -> Res<PathBuf> {
    let home = std::env::var("USERPROFILE").map_err(|_| "Your Documents folder was not found.")?;
    Ok(["OneDrive/Documents", "Documents"].iter().map(|d| Path::new(&home).join(d)).find(|d| d.is_dir()).unwrap_or_else(|| Path::new(&home).join("Documents")))
}
fn copy_name(doc: &Obj, other: &str, a: &Value) -> Res<PathBuf> {
    let folder = documents()?.join("MahAi copies");
    fs::create_dir_all(&folder).map_err(|e| format!("No copy could be made, so nothing was changed: {e}"))?;
    let name = doc.text("Name")?;
    let (stem, end) = match name.rsplit_once('.') { Some((a, b)) if b.len() <= 5 => (a.to_string(), b.to_string()), _ => (name, other.to_string()) };
    let now: String = s(a, "now").chars().filter(|c| c.is_ascii_digit() || " .-".contains(*c)).collect();
    for n in 0.. {
        let path = folder.join(if n == 0 { format!("{stem} (before MahAi, {now}).{end}") } else { format!("{stem} (before MahAi, {now}, {n}).{end}") });
        if !path.exists() { return Ok(path); }
    }
    unreachable!()
}
fn copy_by_office(doc: &Obj, other: &str, a: &Value) -> Res<String> {
    let path = copy_name(doc, other, a)?;
    doc.call("SaveCopyAs", vec![words(&path.to_string_lossy())]).map_err(|e| format!("No copy could be made, so nothing was changed: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

// ---------------------------------------------------------------- Excel

fn column(mut n: i64) -> String {
    let mut out = String::new();
    while n > 0 { out.insert(0, (b'A' + ((n - 1) % 26) as u8) as char); n = (n - 1) / 26; }
    out
}
// Excel says yes, no, or nothing when some are hidden and some are not; then each half is asked.
fn hidden(sheet: &Obj, rows: bool, a: i64, b: i64, out: &mut Vec<i64>) -> Res<()> {
    if out.len() > 3000 { return Ok(()); }
    let range = if rows { format!("{a}:{b}") } else { format!("{}:{}", column(a), column(b)) };
    match sheet.get("Range", vec![words(&range)])?.at(if rows { "EntireRow" } else { "EntireColumn" })?.json("Hidden")? {
        Value::Bool(false) => {}
        Value::Bool(true) => out.extend(a..=b),
        _ if a < b => { let half = (a + b) / 2; hidden(sheet, rows, a, half, out)?; hidden(sheet, rows, half + 1, b, out)?; }
        _ => {}
    }
    Ok(())
}
fn block(v: Value) -> Vec<Vec<Value>> { // one single cell comes without its row
    match v { Value::Array(rows) => rows.into_iter().map(|r| if let Value::Array(r) = r { r } else { vec![r] }).collect(), v => vec![vec![v]] }
}
fn excel_read(a: &Value) -> Res<Value> {
    let (app, book) = document(EXCEL, "Excel", "Workbooks", "ActiveWorkbook", s(a, "document"))?;
    let (all, mut sheets) = (book.at("Worksheets")?, vec![]);
    let mut left = MOST_CELLS;
    for i in 1..=all.number("Count")? {
        let sheet = all.item(i as i32)?;
        let name = sheet.text("Name")?;
        if !s(a, "sheet").is_empty() && !name.eq_ignore_ascii_case(s(a, "sheet")) { continue; }
        let mut used = if s(a, "range").is_empty() { sheet.at("UsedRange")? } else { sheet.get("Range", vec![words(s(a, "range"))])? };
        let (r0, c0) = (used.number("Row")?, used.number("Column")?);
        let (mut rows, cols) = (used.at("Rows")?.number("Count")?, used.at("Columns")?.number("Count")?);
        let short = rows * cols > left;
        if short { rows = (left / cols.max(1)).max(1); used = used.get("Resize", vec![(rows as i32).into(), (cols as i32).into()])?; }
        left -= rows * cols;
        let (formulas, values, mut cells) = (block(used.json("Formula")?), block(used.json("Value")?), vec![]);
        for (r, (fs, vs)) in formulas.into_iter().zip(values).enumerate() {
            for (c, (f, v)) in fs.into_iter().zip(vs).enumerate() {
                let f = if f.as_str().is_some_and(|t| t.starts_with('=') && t.len() > 1) && v != f { f } else { Value::Null };
                if v.is_null() && f.is_null() || v == "" && f.is_null() { continue; }
                cells.push(json!([r0 + r as i64, c0 + c as i64, f, v]));
            }
        }
        let (mut hr, mut hc) = (vec![], vec![]);
        hidden(&sheet, true, r0, r0 + rows - 1, &mut hr)?;
        hidden(&sheet, false, c0, c0 + cols - 1, &mut hc)?;
        sheets.push(json!({ "name": name, "hidden": sheet.number("Visible")? != -1, "hiddenRows": hr, "hiddenCols": hc, "cells": cells, "short": short }));
        if left <= 0 { break; }
    }
    if sheets.is_empty() { return Err(format!("There is no sheet \u{201c}{}\u{201d}.", s(a, "sheet"))); }
    let selected = app.at("Selection").and_then(|x| x.text("Address")).unwrap_or_default().replace('$', "");
    let front = book.at("ActiveSheet").and_then(|x| x.text("Name")).unwrap_or_default();
    Ok(json!({ "name": book.text("Name")?, "sheets": sheets, "front": front, "selected": selected }))
}
fn put_formula(cell: &Obj, v: &Value) -> Res<()> {
    match v {
        Value::Number(n) => cell.set("Formula", n.as_f64().unwrap_or(0.0)),
        Value::Bool(b) => cell.set("Formula", *b),
        Value::Null => cell.set("Formula", words("")),
        v => cell.set("Formula", words(v.as_str().unwrap_or(""))),
    }
}
fn excel_change(a: &Value) -> Res<Value> {
    let (_, book) = document(EXCEL, "Excel", "Workbooks", "ActiveWorkbook", s(a, "document"))?;
    let sheets = book.at("Worksheets")?;
    let find = |x: &Value| -> Res<Obj> { sheets.item(words(s(x, "sheet"))).map_err(|_| format!("There is no sheet \u{201c}{}\u{201d}.", s(x, "sheet")))?.get("Range", vec![words(s(x, "cell"))]) };
    for x in list(a, "cells") { // all is looked at before anything is touched
        if find(x)?.number("Count")? != 1 { return Err(format!("{} is more than one cell.", s(x, "cell"))); }
    }
    for x in list(a, "marks") { find(x)?; }
    let copy = copy_by_office(&book, "xlsx", a)?;
    let (mut old, mut trouble) = (vec![], vec![]);
    for x in list(a, "cells") {
        let cell = find(x)?;
        let (formula, value) = (cell.json("Formula")?, cell.json("Value")?);
        let before = match value.as_str() { Some(t) if formula == value && !t.is_empty() => json!(format!("'{t}")), _ => formula }; // text stays text when it is put back, also "400"
        match put_formula(&cell, &x["value"]) {
            Ok(()) => old.push(json!({ "sheet": s(x, "sheet"), "cell": s(x, "cell"), "value": before })),
            Err(e) => trouble.push(format!("{}: {e}", s(x, "cell"))),
        }
    }
    for x in list(a, "marks") {
        let range = find(x)?;
        let inside = range.at("Interior")?;
        let (color, plain_before) = (inside.json("Color")?, inside.json("ColorIndex")? == json!(-4142));
        if let Err(e) = inside.set("Color", 0x66D9FF_i32) { trouble.push(format!("{}: {e}", s(x, "cell"))); continue; }
        let first = range.get("Cells", vec![])?.get("Item", vec![1.into(), 1.into()])?;
        let noted = !s(x, "note").is_empty() && first.maybe("Comment", vec![])?.is_none() && first.call("AddComment", vec![words(&format!("MahAi: {}", s(x, "note")))]).is_ok();
        old.push(json!({ "sheet": s(x, "sheet"), "cell": s(x, "cell"), "color": color, "plain": plain_before, "noted": noted }));
    }
    Ok(json!({ "copy": copy, "trouble": trouble, "undo": { "document": book.text("Name")?, "old": old } }))
}
fn excel_undo(a: &Value) -> Res<Value> {
    let (_, book) = document(EXCEL, "Excel", "Workbooks", "ActiveWorkbook", s(a, "document"))?;
    let sheets = book.at("Worksheets")?;
    for x in list(a, "old").iter().rev() {
        let range = sheets.item(words(s(x, "sheet")))?.get("Range", vec![words(s(x, "cell"))])?;
        if x.get("plain").is_none() { put_formula(&range, &x["value"])?; continue; }
        let inside = range.at("Interior")?;
        if x["plain"] == true || !x["color"].is_number() { inside.set("ColorIndex", -4142)?; } else { inside.set("Color", x["color"].as_f64().unwrap_or(0.0) as i32)?; }
        if x["noted"] == true {
            if let Some(c) = range.get("Cells", vec![])?.get("Item", vec![1.into(), 1.into()])?.maybe("Comment", vec![])? { c.call("Delete", vec![])?; }
        }
    }
    Ok(json!({}))
}

// ---------------------------------------------------------------- Word

fn tidy(text: &str) -> String { text.replace("\r\x07", "\n").replace('\x07', "").replace(['\r', '\x0b', '\x0c'], "\n") }
fn word_read(a: &Value) -> Res<Value> {
    let (app, doc) = document(WORD, "Word", "Documents", "ActiveDocument", s(a, "document"))?;
    let selected = app.at("Selection").and_then(|x| x.text("Text")).map(|t| tidy(&t)).unwrap_or_default();
    Ok(json!({ "name": doc.text("Name")?, "text": tidy(&doc.at("Content")?.text("Text")?), "selected": if selected.trim().chars().count() > 1 { selected } else { String::new() } }))
}
fn wide(t: &str) -> Vec<u16> { t.encode_utf16().collect() }
// Finds the passage and changes only the words that differ, so the change marks stay easy to read.
fn correct(doc: &Obj, find: &str, with: &str) -> Res<bool> {
    let (find, with) = (find.replace("\r\n", "\r").replace('\n', "\r"), with.replace("\r\n", "\r").replace('\n', "\r"));
    let (old, new) = (wide(&find), wide(&with));
    if old.is_empty() { return Ok(false); }
    let range = doc.at("Content")?;
    let start: String = find.split('\r').next().unwrap_or("").chars().take(100).collect(); // Word looks for 255 signs at most, and its own signs count double
    if start.trim().is_empty() { return Ok(false); }
    let search = range.at("Find")?;
    search.call("ClearFormatting", vec![])?;
    for _ in 0..200 {
        // text, case, whole words, wildcards, sounds like, all forms, forward, wrap (stop at the end)
        let hit = search.call("Execute", vec![words(&start.replace('^', "^^")), true.into(), false.into(), false.into(), false.into(), false.into(), true.into(), 0.into()])?;
        if plain(&hit) != json!(true) { return Ok(false); }
        let from = range.number("Start")?;
        let whole = doc.get("Range", vec![(from as i32).into(), ((from + old.len() as i64) as i32).into()]);
        if let Ok(whole) = whole {
            if wide(&whole.text("Text")?) == old {
                let front = old.iter().zip(&new).take_while(|(a, b)| a == b).count();
                let mut front = front;
                while front > 0 && old.get(front - 1).is_some_and(|c| *c != 32) && front < old.len().max(new.len()) { front -= 1; } // whole words
                let mut back = old[front..].iter().rev().zip(new[front..].iter().rev()).take_while(|(a, b)| a == b).count();
                while back > 0 && old[old.len() - back] != 32 { back -= 1; }
                let part = doc.get("Range", vec![((from + front as i64) as i32).into(), ((from + (old.len() - back) as i64) as i32).into()])?;
                let text = String::from_utf16_lossy(&new[front..new.len() - back]);
                if text.is_empty() { part.call("Delete", vec![])?; } else if front + back == old.len() { part.call("InsertAfter", vec![words(&text)])?; } else { part.set("Text", words(&text))?; }
                return Ok(true);
            }
        }
        range.call("Collapse", vec![0.into()])?; // go on after this one
    }
    Ok(false)
}
fn write_lines(doc: &Obj, text: &str) -> Res<()> { // # and ## are headings, - is a list
    let lines: Vec<&str> = text.lines().collect();
    for (i, line) in lines.iter().enumerate() {
        let (style, line) = if let Some(t) = line.strip_prefix("## ") { (-3, t) } else if let Some(t) = line.strip_prefix("# ") { (-2, t) } else if let Some(t) = line.strip_prefix("- ") { (-49, t) } else { (-1, *line) };
        doc.at("Content")?.call("InsertAfter", vec![words(line)])?;
        doc.at("Paragraphs")?.at("Last")?.set("Style", style)?;
        if i + 1 < lines.len() { doc.at("Content")?.call("InsertParagraphAfter", vec![])?; }
    }
    Ok(())
}
fn word_change(a: &Value) -> Res<Value> {
    if s(a, "where") == "new" {
        let app = open(WORD, "Word")?;
        app.set("Visible", true)?;
        let doc = app.at("Documents")?.get("Add", vec![])?;
        write_lines(&doc, s(a, "text"))?;
        let _ = app.call("Activate", vec![]);
        return Ok(json!({ "name": doc.text("Name")? }));
    }
    let (app, doc) = document(WORD, "Word", "Documents", "ActiveDocument", s(a, "document"))?;
    let on_disk = PathBuf::from(doc.text("FullName")?);
    let copy = if on_disk.is_absolute() && on_disk.is_file() { let to = copy_name(&doc, "docx", a)?; fs::copy(&on_disk, &to).ok().map(|_| to.to_string_lossy().into_owned()) } else { None };
    let before = doc.json("TrackRevisions")? == json!(true);
    doc.set("TrackRevisions", true)?;
    let work = || -> Res<Vec<String>> {
        let mut lost = vec![];
        for x in list(a, "edits") { if !correct(&doc, s(x, "find"), s(x, "replace"))? { lost.push(s(x, "find").to_string()); } }
        if s(a, "where") == "end" { doc.at("Content")?.call("InsertParagraphAfter", vec![])?; write_lines(&doc, s(a, "text"))?; }
        if s(a, "where") == "cursor" {
            let at = app.at("Selection")?;
            at.call("Collapse", vec![0.into()])?;
            for (i, line) in s(a, "text").lines().enumerate() { if i > 0 { at.call("TypeParagraph", vec![])?; } if !line.is_empty() { at.call("TypeText", vec![words(line)])?; } }
        }
        Ok(lost)
    };
    let done = work();
    let _ = doc.set("TrackRevisions", before);
    Ok(json!({ "name": doc.text("Name")?, "copy": copy, "lost": done? }))
}

// ---------------------------------------------------------------- PowerPoint

fn shape_text(shape: &Obj, each: &mut dyn FnMut(&Obj) -> Res<()>) -> Res<()> {
    if shape.number("Type")? == 6 { // a group
        let inside = shape.at("GroupItems")?;
        for i in 1..=inside.number("Count")? { shape_text(&inside.item(i as i32)?, each)?; }
    } else if shape.number("HasTable")? != 0 {
        let table = shape.at("Table")?;
        for r in 1..=table.at("Rows")?.number("Count")? { for c in 1..=table.at("Columns")?.number("Count")? { each(&table.get("Cell", vec![(r as i32).into(), (c as i32).into()])?.at("Shape")?.at("TextFrame")?.at("TextRange")?)?; } }
    } else if shape.number("HasTextFrame")? != 0 { each(&shape.at("TextFrame")?.at("TextRange")?)?; }
    Ok(())
}
fn each_text(slide: &Obj, each: &mut dyn FnMut(&Obj) -> Res<()>) -> Res<()> {
    let shapes = slide.at("Shapes")?;
    for i in 1..=shapes.number("Count")? { shape_text(&shapes.item(i as i32)?, each)?; }
    Ok(())
}
fn notes_of(slide: &Obj) -> Res<Obj> { slide.at("NotesPage")?.at("Shapes")?.get("Placeholders", vec![])?.item(2)?.at("TextFrame")?.at("TextRange") }
fn slides_read(a: &Value) -> Res<Value> {
    let (_, deck) = document(SLIDES, "PowerPoint", "Presentations", "ActivePresentation", s(a, "document"))?;
    let (all, mut out) = (deck.at("Slides")?, vec![]);
    for n in 1..=all.number("Count")? {
        let (slide, mut text) = (all.item(n as i32)?, vec![]);
        each_text(&slide, &mut |t| { let t = tidy(&t.text("Text")?); if !t.trim().is_empty() { text.push(t); } Ok(()) })?;
        out.push(json!({ "n": n, "text": text.join("\n"), "notes": notes_of(&slide).and_then(|t| t.text("Text")).map(|t| tidy(&t)).unwrap_or_default(), "hidden": slide.at("SlideShowTransition").and_then(|t| t.number("Hidden")).unwrap_or(0) != 0 }));
    }
    Ok(json!({ "name": deck.text("Name")?, "slides": out }))
}
fn slides_change(a: &Value) -> Res<Value> {
    let fresh = a["new"] == true;
    let (deck, copy) = if fresh {
        let app = open(SLIDES, "PowerPoint")?;
        app.set("Visible", -1)?;
        (app.at("Presentations")?.get("Add", vec![(-1).into()])?, None)
    } else {
        let (_, deck) = document(SLIDES, "PowerPoint", "Presentations", "ActivePresentation", s(a, "document"))?;
        let copy = copy_by_office(&deck, "pptx", a)?;
        (deck, Some(copy))
    };
    let (all, mut lost) = (deck.at("Slides")?, vec![]);
    for x in list(a, "edits") {
        let mut hit = false;
        if let Some(n) = x["slide"].as_i64().filter(|n| *n >= 1 && *n <= all.number("Count").unwrap_or(0)) {
            let find = s(x, "find").replace('\n', "\r");
            each_text(&all.item(n as i32)?, &mut |t| {
                // text, new text, after, case, whole words
                if !hit && !find.is_empty() && t.text("Text")?.contains(&find) { hit = t.maybe("Replace", vec![words(&find), words(&s(x, "replace").replace('\n', "\r")), 0.into(), (-1).into(), 0.into()])?.is_some(); }
                Ok(())
            })?;
        }
        if !hit { lost.push(s(x, "find").to_string()); }
    }
    for (i, x) in list(a, "slides").iter().enumerate() {
        let points: Vec<&str> = list(x, "bullets").iter().filter_map(|b| b.as_str()).collect();
        let slide = all.get("Add", vec![((all.number("Count")? + 1) as i32).into(), (if fresh && i == 0 && points.len() <= 1 { 1 } else { 2 }).into()])?; // a title slide, or title and text
        slide.at("Shapes")?.at("Title")?.at("TextFrame")?.at("TextRange")?.set("Text", words(s(x, "title")))?;
        if !points.is_empty() { slide.at("Shapes")?.get("Placeholders", vec![])?.item(2)?.at("TextFrame")?.at("TextRange")?.set("Text", words(&points.join("\r")))?; }
        if !s(x, "notes").is_empty() { notes_of(&slide)?.set("Text", words(&s(x, "notes").replace('\n', "\r")))?; }
    }
    Ok(json!({ "name": deck.text("Name")?, "copy": copy, "lost": lost }))
}

// ---------------------------------------------------------------- classic Outlook

fn outlook() -> Res<(Obj, Obj)> {
    if !installed(OUTLOOK) { return Err("Classic Outlook is not installed on this PC. The new Outlook does not let other programs in.".into()); }
    let app = open(OUTLOOK, "Outlook")?;
    let space = app.get("GetNamespace", vec![words("MAPI")])?;
    Ok((app, space))
}
fn cut(t: String, n: usize) -> String { if t.chars().count() > n { t.chars().take(n).collect::<String>() + "\u{2026}" } else { t } }
fn mail_list(a: &Value) -> Res<Value> {
    let (_, space) = outlook()?;
    let sent = s(a, "folder") == "sent";
    let items = space.get("GetDefaultFolder", vec![if sent { 5 } else { 6 }.into()])?.at("Items")?;
    let when = if sent { "SentOn" } else { "ReceivedTime" };
    items.call("Sort", vec![words(&format!("[{when}]")), true.into()])?;
    let since = if s(a, "since").is_empty() { 0.0 } else { day_number(s(a, "since"))? };
    let (look, most, mut out, mut seen) = (s(a, "search").to_lowercase(), a["count"].as_i64().unwrap_or(10).clamp(1, 25) as usize, vec![], 0);
    let mut next = items.maybe("GetFirst", vec![])?;
    while let Some(m) = next {
        seen += 1;
        if out.len() >= most || seen > 600 { break; }
        if m.number("Class")? == 43 {
            let at = m.text(when)?;
            if since > 0.0 && day_number(&at).unwrap_or(0.0) < since { break; }
            let (from, subject) = (if sent { m.text("To")? } else { m.text("SenderName")? }, m.text("Subject")?);
            let unread = m.json("UnRead")? == json!(true);
            if (a["unread"] != true || unread) && (look.is_empty() || from.to_lowercase().contains(&look) || subject.to_lowercase().contains(&look) || m.text("Body")?.to_lowercase().contains(&look)) {
                out.push(json!({ "id": m.text("EntryID")?, "at": at, if sent { "to" } else { "from" }: from, "subject": subject, "unread": unread, "start": cut(m.text("Body")?.split_whitespace().collect::<Vec<_>>().join(" "), 250) }));
            }
        }
        next = items.maybe("GetNext", vec![])?;
    }
    Ok(json!(out))
}
fn mail_read(a: &Value) -> Res<Value> {
    let (_, space) = outlook()?;
    let m = space.get("GetItemFromID", vec![words(s(a, "id"))])?;
    let files = m.at("Attachments")?;
    let attached: Vec<String> = (1..=files.number("Count")?).filter_map(|i| files.item(i as i32).ok()?.text("FileName").ok()).collect();
    Ok(json!({ "from": m.text("SenderName")?, "to": m.text("To")?, "cc": m.text("CC")?, "at": m.text("ReceivedTime")?, "subject": m.text("Subject")?, "attached": attached, "text": cut(m.text("Body")?, 25000) }))
}
// Opens a finished mail in Outlook. Only the user presses Send.
fn mail_draft(a: &Value) -> Res<Value> {
    let (app, space) = outlook()?;
    let mail = if s(a, "reply_to").is_empty() { app.get("CreateItem", vec![0.into()])? } else { space.get("GetItemFromID", vec![words(s(a, "reply_to"))])?.get(if a["all"] == true { "ReplyAll" } else { "Reply" }, vec![])? };
    for (field, name) in [("to", "To"), ("cc", "CC"), ("subject", "Subject")] { if !s(a, field).is_empty() { mail.set(name, words(s(a, field)))?; } }
    mail.call("Display", vec![false.into()])?; // now Outlook has put the signature in
    let html = mail.text("HTMLBody")?;
    let safe = s(a, "text").replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace("\r\n", "\n").replace('\n', "<br>");
    let safe = format!("<div style=\"font-family:Calibri,sans-serif;font-size:11pt\">{safe}</div>");
    let at = html.to_ascii_lowercase().find("<body").and_then(|i| html[i..].find('>').map(|j| i + j + 1)).unwrap_or(0);
    mail.set("HTMLBody", words(&format!("{}{safe}{}", &html[..at], &html[at..])))?;
    mail.call("Save", vec![])?;
    Ok(json!({ "to": mail.text("To")?, "subject": mail.text("Subject")? }))
}
fn calendar_read(a: &Value) -> Res<Value> {
    let (_, space) = outlook()?;
    let (from, to) = (day_number(s(a, "from"))?, day_number(s(a, "to"))?);
    let items = space.get("GetDefaultFolder", vec![9.into()])?.at("Items")?;
    items.call("Sort", vec![words("[Start]"), false.into()])?;
    items.set("IncludeRecurrences", true)?;
    let mine = items.get("Restrict", vec![words(&format!("[Start] < '{}' AND [End] > '{}'", day_as_here(to), day_as_here(from)))])?;
    let (mut out, mut next) = (vec![], mine.maybe("GetFirst", vec![])?);
    while let Some(x) = next { // with repeated appointments Outlook can't say how many there are
        if out.len() >= 200 { break; }
        out.push(json!({ "start": x.text("Start")?, "end": x.text("End")?, "all_day": x.json("AllDayEvent")?, "subject": x.text("Subject")?, "where": x.text("Location")?, "status": match x.number("BusyStatus")? { 0 => "free", 1 => "tentative", 3 => "out of office", _ => "busy" } }));
        next = mine.maybe("GetNext", vec![])?;
    }
    Ok(json!(out))
}
fn calendar_add(a: &Value) -> Res<Value> {
    let (app, _) = outlook()?;
    let (from, to) = (day_number(s(a, "start"))?, day_number(s(a, "end"))?);
    if to < from { return Err("The end is before the start.".into()); }
    let x = app.get("CreateItem", vec![1.into()])?;
    x.set("Subject", words(s(a, "subject")))?;
    if a["all_day"] == true { x.set("AllDayEvent", true)?; }
    x.set("Start", date(from))?;
    x.set("End", date(to))?;
    if !s(a, "where").is_empty() { x.set("Location", words(s(a, "where")))?; }
    if !s(a, "notes").is_empty() { x.set("Body", words(s(a, "notes")))?; }
    x.call("Save", vec![])?;
    Ok(json!({ "start": x.text("Start")?, "end": x.text("End")? }))
}
