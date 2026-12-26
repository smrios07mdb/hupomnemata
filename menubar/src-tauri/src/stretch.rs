//! Stretching videos (`hupo-menubar-stretch`): open one on YouTube in the
//! default browser and pause Spotify. The web view names a video id only; the
//! address is built here, so no text of its own reaches `open`.

use std::process::Command;

use tauri::{AppHandle, Manager};

use crate::sound::Sound;

const WATCH_URL: &str = "https://www.youtube.com/watch?v=";

/// The one address a video id may open: `^[A-Za-z0-9_-]{11}$` after
/// [`WATCH_URL`], or nothing.
pub fn watch_url(id: &str) -> Option<String> {
    let ok = id.len() == 11
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    ok.then(|| format!("{WATCH_URL}{id}"))
}

#[tauri::command]
pub fn stretch_open(app: AppHandle, id: String) -> Result<(), String> {
    let url = watch_url(&id).ok_or("not a video id")?;
    // Queued, not waited for: the browser opens at once.
    app.state::<Sound>().stretch();
    crate::hide(&app);
    Command::new("/usr/bin/open")
        .arg(url)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::watch_url;

    #[test]
    fn a_video_id_opens_its_watch_page() {
        assert_eq!(
            watch_url("yLDAHd_C7G0").as_deref(),
            Some("https://www.youtube.com/watch?v=yLDAHd_C7G0")
        );
        assert!(watch_url("-no4vIRbZxs").is_some());
    }

    #[test]
    fn anything_else_is_refused() {
        for id in [
            "",
            "yLDAHd_C7G",   // 10
            "yLDAHd_C7G0x", // 12
            "https://www.youtube.com/watch?v=yLDAHd_C7G0",
            "https://youtube.com.example.com",
            "youtu.be/ab",
            "abc&list=de",
            "abc#defghij",
            "abc defghij",
            "abc%2fdefgh",
            "abcdefghié",
        ] {
            assert_eq!(watch_url(id), None, "{id:?}");
        }
    }
}
