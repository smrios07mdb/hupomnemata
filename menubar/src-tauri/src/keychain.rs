//! The OpenTodo API token in the macOS Keychain (Hupomnemata P6, D6).
//!
//! One generic password: service `net.mdblabs.hupomnemata.menubar`, account
//! `api-token`. The web view asks for it through three commands; only the
//! popover window (`main`) may call them, never a breathing overlay. The
//! token is never logged.

use tauri::WebviewWindow;

pub const SERVICE: &str = "net.mdblabs.hupomnemata.menubar";
pub const ACCOUNT: &str = "api-token";
/// errSecItemNotFound.
const NOT_FOUND: i32 = -25300;
/// The longest token kept; OpenTodo's are far shorter.
const MAX_LEN: usize = 512;

/// Only the popover may read or write the token.
fn check_window(label: &str) -> Result<(), String> {
    if label == "main" {
        Ok(())
    } else {
        Err("not allowed from this window".into())
    }
}

/// A token is printable ASCII without spaces, 1 to 512 characters.
pub fn valid_token(token: &str) -> bool {
    !token.is_empty() && token.len() <= MAX_LEN && token.bytes().all(|b| b.is_ascii_graphic())
}

#[cfg(target_os = "macos")]
mod store {
    use security_framework::passwords::{
        delete_generic_password, get_generic_password, set_generic_password,
    };

    use super::{ACCOUNT, NOT_FOUND, SERVICE};

    pub fn get() -> Result<Option<String>, String> {
        match get_generic_password(SERVICE, ACCOUNT) {
            Ok(bytes) => String::from_utf8(bytes)
                .map(Some)
                .map_err(|_| "stored token is not text".into()),
            Err(e) if e.code() == NOT_FOUND => Ok(None),
            Err(e) => Err(format!("keychain read failed ({})", e.code())),
        }
    }

    pub fn set(token: &str) -> Result<(), String> {
        set_generic_password(SERVICE, ACCOUNT, token.as_bytes())
            .map_err(|e| format!("keychain write failed ({})", e.code()))
    }

    pub fn clear() -> Result<(), String> {
        match delete_generic_password(SERVICE, ACCOUNT) {
            Ok(()) => Ok(()),
            Err(e) if e.code() == NOT_FOUND => Ok(()),
            Err(e) => Err(format!("keychain delete failed ({})", e.code())),
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod store {
    pub fn get() -> Result<Option<String>, String> {
        Ok(None)
    }
    pub fn set(_token: &str) -> Result<(), String> {
        Err("no keychain on this platform".into())
    }
    pub fn clear() -> Result<(), String> {
        Ok(())
    }
}

/// The stored token, or `null` when there is none.
#[tauri::command]
pub fn keychain_get(window: WebviewWindow) -> Result<Option<String>, String> {
    check_window(window.label())?;
    store::get()
}

/// Store (or replace) the token.
#[tauri::command]
pub fn keychain_set(window: WebviewWindow, token: String) -> Result<(), String> {
    check_window(window.label())?;
    if !valid_token(&token) {
        return Err("invalid token".into());
    }
    store::set(&token)
}

/// Remove the token; nothing stored is not an error.
#[tauri::command]
pub fn keychain_clear(window: WebviewWindow) -> Result<(), String> {
    check_window(window.label())?;
    store::clear()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_popover_window() {
        assert!(check_window("main").is_ok());
        assert!(check_window("breathe-0").is_err());
    }

    #[test]
    fn token_shape() {
        assert!(valid_token("ot_abcDEF123_-"));
        assert!(!valid_token(""));
        assert!(!valid_token("ot_ab c"));
        assert!(!valid_token("ot_ab\n"));
        assert!(!valid_token(&"a".repeat(513)));
        assert!(valid_token(&"a".repeat(512)));
    }

    #[test]
    fn fixed_names() {
        assert_eq!(SERVICE, "net.mdblabs.hupomnemata.menubar");
        assert_eq!(ACCOUNT, "api-token");
    }
}
