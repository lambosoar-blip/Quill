// Speaking to Office the way its own macros do: by name (IDispatch).
use serde_json::{json, Value};
use std::{thread, time::Duration};
use windows::{
    core::{Interface, BSTR, GUID, HRESULT, HSTRING, PCWSTR},
    Win32::{
        Foundation::{DECIMAL, VARIANT_BOOL},
        Globalization::{GetDateFormatEx, GetTimeFormatEx, DATE_SHORTDATE, TIME_NOSECONDS},
        System::{
            Com::{CLSIDFromProgID, CoCreateInstance, CoInitializeEx, IDispatch, CLSCTX_LOCAL_SERVER, COINIT_APARTMENTTHREADED, DISPATCH_FLAGS, DISPATCH_METHOD, DISPATCH_PROPERTYGET, DISPATCH_PROPERTYPUT, DISPPARAMS, EXCEPINFO, SAFEARRAY},
            Ole::{GetActiveObject, SafeArrayGetDim, SafeArrayGetElement, SafeArrayGetLBound, SafeArrayGetUBound, VarR8FromDec, DISPID_PROPERTYPUT},
            Variant::{VARENUM, VARIANT, VT_ARRAY, VT_BOOL, VT_BSTR, VT_CY, VT_DATE, VT_DECIMAL, VT_DISPATCH, VT_ERROR, VT_I1, VT_I2, VT_I4, VT_I8, VT_INT, VT_R4, VT_R8, VT_UI1, VT_UI2, VT_UI4, VT_UI8, VT_UINT, VT_VARIANT},
        },
    },
};

pub type Res<T> = Result<T, String>;
const ENGLISH: u32 = 0x409; // Excel's formulas are English in this way of speaking, whatever the language of Windows
const BUSY: [i32; 3] = [0x8001_0001u32 as i32, 0x8001_010Au32 as i32, 0x800A_C472u32 as i32];

pub fn start() {
    unsafe { let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED); }
}

pub struct Obj(IDispatch);

fn class(name: &str) -> Option<GUID> { unsafe { CLSIDFromProgID(&HSTRING::from(name)).ok() } }
pub fn installed(name: &str) -> bool { class(name).is_some() }
pub fn running(name: &str) -> Option<Obj> {
    let id = class(name)?;
    let mut found = None;
    unsafe { GetActiveObject(&id, None, &mut found).ok()? };
    found?.cast().ok().map(Obj)
}
pub fn open(name: &str, called: &str) -> Res<Obj> { // the one that is running, or a new one
    if let Some(app) = running(name) { return Ok(app); }
    let id = class(name).ok_or_else(|| format!("{called} is not installed on this PC."))?;
    unsafe { CoCreateInstance::<_, IDispatch>(&id, None, CLSCTX_LOCAL_SERVER) }.map(Obj).map_err(|e| format!("{called} could not be started: {}", e.message()))
}

pub fn date(days: f64) -> VARIANT {
    let mut v = VARIANT::default();
    unsafe { let inner = &mut v.Anonymous.Anonymous; inner.vt = VT_DATE; inner.Anonymous.date = days; }
    v
}

impl Obj {
    fn invoke(&self, name: &str, how: DISPATCH_FLAGS, args: Vec<VARIANT>) -> Res<VARIANT> {
        let wide = HSTRING::from(name);
        let none = GUID::zeroed();
        let mut args: Vec<VARIANT> = args.into_iter().rev().collect(); // the last argument comes first
        let mut put = DISPID_PROPERTYPUT;
        let mut tries = 0;
        loop {
            let (mut id, mut answer, mut trouble) = (0i32, VARIANT::default(), EXCEPINFO::default());
            let done = unsafe {
                self.0.GetIDsOfNames(&none, &PCWSTR(wide.as_ptr()), 1, ENGLISH, &mut id).and_then(|_| {
                    let mut p = DISPPARAMS { rgvarg: args.as_mut_ptr(), cArgs: args.len() as u32, ..Default::default() };
                    if how == DISPATCH_PROPERTYPUT { p.cNamedArgs = 1; p.rgdispidNamedArgs = &mut put; }
                    self.0.Invoke(id, &none, ENGLISH, how, &p, Some(&mut answer), Some(&mut trouble), None)
                })
            };
            let Err(e) = done else { return Ok(answer) };
            let said = unsafe { std::mem::ManuallyDrop::take(&mut trouble.bstrDescription) }.to_string();
            let _ = unsafe { (std::mem::ManuallyDrop::take(&mut trouble.bstrSource), std::mem::ManuallyDrop::take(&mut trouble.bstrHelpFile)) };
            if BUSY.contains(&e.code().0) || BUSY.contains(&trouble.scode) {
                tries += 1;
                if tries > 24 { return Err("Office is busy. If you are typing in a cell or a window is waiting for an answer, finish that first.".into()); }
                thread::sleep(Duration::from_millis(250));
                continue;
            }
            return Err(if said.is_empty() { format!("{name}: {} ({:08X})", HRESULT(e.code().0).message(), e.code().0) } else { said });
        }
    }
    pub fn value(&self, name: &str, args: Vec<VARIANT>) -> Res<VARIANT> { self.invoke(name, DISPATCH_PROPERTYGET | DISPATCH_METHOD, args) }
    pub fn call(&self, name: &str, args: Vec<VARIANT>) -> Res<VARIANT> { self.invoke(name, DISPATCH_METHOD, args) }
    pub fn set(&self, name: &str, value: impl Into<VARIANT>) -> Res<()> { self.invoke(name, DISPATCH_PROPERTYPUT, vec![value.into()]).map(|_| ()) }
    pub fn maybe(&self, name: &str, args: Vec<VARIANT>) -> Res<Option<Obj>> { Ok(object(&self.value(name, args)?)) }
    pub fn get(&self, name: &str, args: Vec<VARIANT>) -> Res<Obj> { self.maybe(name, args)?.ok_or_else(|| format!("{name} is not there")) }
    pub fn at(&self, name: &str) -> Res<Obj> { self.get(name, vec![]) }
    pub fn json(&self, name: &str) -> Res<Value> { Ok(plain(&self.value(name, vec![])?)) }
    pub fn text(&self, name: &str) -> Res<String> { Ok(self.json(name)?.as_str().unwrap_or("").to_string()) }
    pub fn number(&self, name: &str) -> Res<i64> { let v = self.json(name)?; Ok(v.as_i64().or(v.as_f64().map(|n| n as i64)).or(v.as_bool().map(|b| -(b as i64))).unwrap_or(0)) }
    pub fn item(&self, which: impl Into<VARIANT>) -> Res<Obj> { self.get("Item", vec![which.into()]) }
}

fn kind(v: &VARIANT) -> VARENUM { unsafe { v.Anonymous.Anonymous.vt } }
fn object(v: &VARIANT) -> Option<Obj> {
    if kind(v) != VT_DISPATCH { return None; }
    unsafe { v.Anonymous.Anonymous.Anonymous.pdispVal.as_ref().map(|d| Obj(d.clone())) }
}
pub fn plain(v: &VARIANT) -> Value {
    unsafe {
        let inner = &v.Anonymous.Anonymous;
        let x = &inner.Anonymous;
        match inner.vt {
            VT_BSTR => json!(x.bstrVal.to_string()),
            VT_R8 => json!(x.dblVal),
            VT_R4 => json!(x.fltVal as f64),
            VT_I2 => json!(x.iVal),
            VT_I4 | VT_INT => json!(x.lVal),
            VT_I8 => json!(x.llVal),
            VT_I1 => json!(x.cVal as i32),
            VT_UI1 => json!(x.bVal),
            VT_UI2 => json!(x.uiVal),
            VT_UI4 | VT_UINT => json!(x.ulVal),
            VT_UI8 => json!(x.ullVal),
            VT_BOOL => json!(x.boolVal != VARIANT_BOOL(0)),
            VT_DATE => json!(day_text(x.date)),
            VT_CY => json!(x.cyVal.int64 as f64 / 10000.0),
            VT_DECIMAL => { let d: DECIMAL = v.Anonymous.decVal; VarR8FromDec(&d).map(|n| json!(n)).unwrap_or(Value::Null) }
            VT_ERROR => json!({ "e": match x.scode & 0xFFFF { 2000 => "#NULL!", 2007 => "#DIV/0!", 2015 => "#VALUE!", 2023 => "#REF!", 2029 => "#NAME?", 2036 => "#NUM!", 2042 => "#N/A", _ => "#ERROR" } }),
            t if t.0 == VT_ARRAY.0 | VT_VARIANT.0 => rows(x.parray).unwrap_or(Value::Null),
            _ => Value::Null,
        }
    }
}
unsafe fn rows(a: *const SAFEARRAY) -> windows::core::Result<Value> { // a block of cells: a list of rows
    if SafeArrayGetDim(a) != 2 { return Ok(Value::Null); }
    let (r0, r1, c0, c1) = (SafeArrayGetLBound(a, 1)?, SafeArrayGetUBound(a, 1)?, SafeArrayGetLBound(a, 2)?, SafeArrayGetUBound(a, 2)?);
    let mut out = Vec::with_capacity((r1 - r0 + 1).max(0) as usize);
    for r in r0..=r1 {
        let mut row = Vec::with_capacity((c1 - c0 + 1).max(0) as usize);
        for c in c0..=c1 {
            let mut v = VARIANT::default();
            SafeArrayGetElement(a, [r, c].as_ptr(), &mut v as *mut _ as *mut _)?;
            row.push(plain(&v));
        }
        out.push(Value::Array(row));
    }
    Ok(Value::Array(out))
}

// Office counts days since 30 December 1899, in local time.
fn civil(z: i64) -> (i64, i64, i64) {
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, doy - (153 * mp + 2) / 5 + 1)
}
fn days(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468
}
pub fn day_text(date: f64) -> String { // 2026-12-28 or 2026-12-28 20:56
    let minutes = (date * 1440.0).round() as i64;
    let (y, m, d) = civil(minutes.div_euclid(1440) - 25569);
    let t = minutes.rem_euclid(1440);
    if t == 0 { format!("{y:04}-{m:02}-{d:02}") } else { format!("{y:04}-{m:02}-{d:02} {:02}:{:02}", t / 60, t % 60) }
}
pub fn day_number(text: &str) -> Res<f64> {
    let n: Vec<i64> = text.split(['-', ' ', 'T', ':']).filter_map(|p| p.parse().ok()).collect();
    if n.len() < 3 || !(1..=12).contains(&n[1]) || !(1..=31).contains(&n[2]) { return Err(format!("\u{201c}{text}\u{201d} is not a date like 2026-12-28 14:30.")); }
    Ok((days(n[0], n[1], n[2]) + 25569) as f64 + (n.get(3).unwrap_or(&0) * 60 + n.get(4).unwrap_or(&0)) as f64 / 1440.0)
}
pub fn day_as_here(date: f64) -> String { // as this Windows writes it, which is how Outlook wants to be asked
    let minutes = (date * 1440.0).round() as i64;
    let (y, m, d) = civil(minutes.div_euclid(1440) - 25569);
    let t = minutes.rem_euclid(1440);
    let time = windows::Win32::Foundation::SYSTEMTIME { wYear: y as u16, wMonth: m as u16, wDay: d as u16, wHour: (t / 60) as u16, wMinute: (t % 60) as u16, ..Default::default() };
    let (mut a, mut b) = ([0u16; 80], [0u16; 80]);
    let (n, k) = unsafe { (GetDateFormatEx(PCWSTR::null(), DATE_SHORTDATE, Some(&time), PCWSTR::null(), Some(&mut a), PCWSTR::null()), GetTimeFormatEx(PCWSTR::null(), TIME_NOSECONDS, Some(&time), PCWSTR::null(), Some(&mut b))) };
    format!("{} {}", String::from_utf16_lossy(&a[..(n.max(1) - 1) as usize]), String::from_utf16_lossy(&b[..(k.max(1) - 1) as usize]))
}
pub fn words(text: &str) -> VARIANT { VARIANT::from(BSTR::from(text)) }
