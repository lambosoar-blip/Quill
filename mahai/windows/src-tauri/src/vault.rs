// Locks small texts, such as the Gemini key, with Windows' own protection: only the same Windows user on the same PC can open them.
use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::{LocalFree, HLOCAL},
        Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB},
    },
};

fn run(bytes: &[u8], lock: bool) -> Result<Vec<u8>, String> {
    let (given, mut made) = (CRYPT_INTEGER_BLOB { cbData: bytes.len() as u32, pbData: bytes.as_ptr() as *mut u8 }, CRYPT_INTEGER_BLOB::default());
    unsafe {
        if lock { CryptProtectData(&given, PCWSTR::null(), None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut made) } else { CryptUnprotectData(&given, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut made) }.map_err(|e| e.message())?;
        let out = std::slice::from_raw_parts(made.pbData, made.cbData as usize).to_vec();
        LocalFree(Some(HLOCAL(made.pbData as _)));
        Ok(out)
    }
}

pub fn seal(text: &str) -> Result<String, String> {
    Ok(run(text.as_bytes(), true)?.iter().map(|b| format!("{b:02x}")).collect())
}
pub fn unseal(hex: &str) -> Result<String, String> {
    let bytes = hex.as_bytes().chunks(2).map(|p| std::str::from_utf8(p).ok().and_then(|p| u8::from_str_radix(p, 16).ok())).collect::<Option<Vec<u8>>>().ok_or("Not locked by MahAi")?;
    String::from_utf8(run(&bytes, false)?).map_err(|e| e.to_string())
}
