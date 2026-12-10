//! The blocker's browser calls (Hupomnemata P8b): Apple Events sent to one
//! process, by process id.
//!
//! Until P8b the blocker ran `osascript` with `tell application id "<bundle
//! id>"`. An Apple Event sent that way goes to one process with that bundle
//! id; when a second one runs (a headless Chrome of a developer tool, a
//! second profile), the user's windows were never read and blocking silently
//! stopped (P8 run). AppleScript cannot name one process of several with the
//! same bundle id, and JavaScript for Automation resolves `Application(pid)`
//! back to the bundle id (P8b spike). So this file sends the events itself,
//! each addressed to a process id (`typeKernelProcessID`).
//!
//! Every event has a fixed shape: `get id of every window`, `get URL of
//! <tab> of window id N`, `set URL of <tab> of window id N to <blocked
//! page>`. The variables are the target pid, the window id and, in `set`
//! only, the blocked page. The URL a read returns stays in memory: it is
//! compared here and handed to `blocker.rs`, never put in an event, a log
//! line or a file. An event to a process that has ended fails with `-600`;
//! nothing here can launch a browser.
//!
//! Finding the processes and the frontmost app sends no Apple Event
//! (`NSRunningApplication`, `NSWorkspace`).
//!
//! `appleEventWithEventClass:…` and the keyword setters are behind
//! `objc2-foundation`'s `objc2-core-services` feature, a crate this app does
//! not lock; they are called through `msg_send!` with their plain types
//! (`FourCharCode` is a `u32`).

use std::time::{Duration, Instant};

use objc2::rc::{autoreleasepool, Retained};
use objc2::{msg_send, ClassType};
use objc2_app_kit::{NSRunningApplication, NSWorkspace};
use objc2_foundation::{NSAppleEventDescriptor, NSAppleEventSendOptions, NSString};

use crate::blocker::{status_of, Browser, Dialect, Driver, Proc, Status};
use crate::sound::TIMEOUT;

const fn code(s: &[u8; 4]) -> u32 {
    u32::from_be_bytes(*s)
}

/// `errAETimeout`: what a read that ran out of time reports.
const TIMED_OUT: i64 = -1712;

/// The tab and URL property codes of each dialect (the browsers' `sdef`).
fn tab_codes(d: Dialect) -> (&'static [u8; 4], &'static [u8; 4]) {
    match d {
        // `URL of active tab`
        Dialect::Chromium => (b"acTa", b"URL "),
        // `URL of current tab`
        Dialect::Safari => (b"cTab", b"pURL"),
    }
}

fn set_keyword(record: &NSAppleEventDescriptor, value: &NSAppleEventDescriptor, key: &[u8; 4]) {
    unsafe { msg_send![record, setDescriptor: value, forKeyword: code(key)] }
}

fn set_param(event: &NSAppleEventDescriptor, value: &NSAppleEventDescriptor, key: &[u8; 4]) {
    unsafe { msg_send![event, setParamDescriptor: value, forKeyword: code(key)] }
}

fn param(event: &NSAppleEventDescriptor, key: &[u8; 4]) -> Option<Retained<NSAppleEventDescriptor>> {
    unsafe { msg_send![event, paramDescriptorForKeyword: code(key)] }
}

fn coerce(d: &NSAppleEventDescriptor, to: &[u8; 4]) -> Option<Retained<NSAppleEventDescriptor>> {
    unsafe { msg_send![d, coerceToDescriptorType: code(to)] }
}

fn typed(kind: &[u8; 4], bytes: &[u8]) -> Retained<NSAppleEventDescriptor> {
    unsafe {
        msg_send![
            NSAppleEventDescriptor::class(),
            descriptorWithDescriptorType: code(kind),
            bytes: bytes.as_ptr().cast::<std::ffi::c_void>(),
            length: bytes.len()
        ]
    }
}

/// An object specifier: `want` of form `form` selected by `seld`, in `from`
/// (the application when `None`).
fn specifier(
    want: &[u8; 4],
    form: &[u8; 4],
    seld: &NSAppleEventDescriptor,
    from: Option<&NSAppleEventDescriptor>,
) -> Retained<NSAppleEventDescriptor> {
    let record = NSAppleEventDescriptor::recordDescriptor();
    set_keyword(&record, &NSAppleEventDescriptor::descriptorWithTypeCode(code(want)), b"want");
    set_keyword(&record, &NSAppleEventDescriptor::descriptorWithEnumCode(code(form)), b"form");
    set_keyword(&record, seld, b"seld");
    let app = NSAppleEventDescriptor::nullDescriptor();
    set_keyword(&record, from.unwrap_or(&app), b"from");
    coerce(&record, b"obj ").unwrap_or(record)
}

fn property(prop: &[u8; 4], of: &NSAppleEventDescriptor) -> Retained<NSAppleEventDescriptor> {
    specifier(b"prop", b"prop", &NSAppleEventDescriptor::descriptorWithTypeCode(code(prop)), Some(of))
}

/// `id of every window`.
pub(crate) fn window_ids() -> Retained<NSAppleEventDescriptor> {
    let every = typed(b"abso", &code(b"all ").to_ne_bytes());
    property(b"ID  ", &specifier(b"cwin", b"indx", &every, None))
}

/// `URL of <tab> of window id <wid>`. A window id that does not fit 32 bits
/// goes as a 64-bit integer.
pub(crate) fn tab_url(d: Dialect, wid: i64) -> Retained<NSAppleEventDescriptor> {
    let id = match i32::try_from(wid) {
        Ok(small) => NSAppleEventDescriptor::descriptorWithInt32(small),
        Err(_) => typed(b"comp", &wid.to_ne_bytes()),
    };
    let window = specifier(b"cwin", b"ID  ", &id, None);
    let (tab, url) = tab_codes(d);
    property(url, &property(tab, &window))
}

/// A `core` event (`getd`, `setd`) addressed to one process.
pub(crate) fn event(pid: i32, id: &[u8; 4], direct: &NSAppleEventDescriptor) -> Retained<NSAppleEventDescriptor> {
    let target = NSAppleEventDescriptor::descriptorWithProcessIdentifier(pid);
    let event: Retained<NSAppleEventDescriptor> = unsafe {
        msg_send![
            NSAppleEventDescriptor::class(),
            appleEventWithEventClass: code(b"core"),
            eventID: code(id),
            targetDescriptor: &*target,
            returnID: -1i16,
            transactionID: 0i32
        ]
    };
    set_param(&event, direct, b"----");
    event
}

/// `set URL of <tab> of window id <wid> to <target>`: the one event that
/// carries a URL, the blocked page.
pub(crate) fn set_url(pid: i32, d: Dialect, wid: i64, target: &str) -> Retained<NSAppleEventDescriptor> {
    let set = event(pid, b"setd", &tab_url(d, wid));
    set_param(&set, &NSAppleEventDescriptor::descriptorWithString(&NSString::from_str(target)), b"data");
    set
}

/// Send and wait for the reply, until `deadline`. The reply's direct
/// object, or the error's code.
fn send(event: &NSAppleEventDescriptor, deadline: Instant) -> Result<Option<Retained<NSAppleEventDescriptor>>, i64> {
    let left = deadline.saturating_duration_since(Instant::now());
    if left < Duration::from_millis(10) {
        return Err(TIMED_OUT);
    }
    match event.sendEventWithOptions_timeout_error(NSAppleEventSendOptions::DefaultOptions, left.as_secs_f64()) {
        Ok(reply) => Ok(param(&reply, b"----")),
        Err(e) => Err(e.code() as i64),
    }
}

fn text(d: &NSAppleEventDescriptor) -> Option<String> {
    d.stringValue().map(|s| s.to_string())
}

/// One process's windows, front to back: `(window id, URL)`; a window whose
/// tab could not be read keeps its place as `(0, "")`.
fn read_pid(d: Dialect, pid: i32) -> Result<Vec<(i64, String)>, Status> {
    let deadline = Instant::now() + TIMEOUT;
    let ids = send(&event(pid, b"getd", &window_ids()), deadline).map_err(status_of)?;
    let Some(ids) = ids else { return Ok(Vec::new()) };
    let Some(list) = coerce(&ids, b"list") else { return Ok(Vec::new()) };
    let mut tabs = Vec::new();
    for i in 1..=list.numberOfItems() {
        // Chrome's window id is text, Safari's an integer: read both as text.
        let wid = list
            .descriptorAtIndex(i)
            .and_then(|w| text(&w))
            .and_then(|t| t.trim().parse::<i64>().ok());
        let Some(wid) = wid else {
            tabs.push((0, String::new()));
            continue;
        };
        match send(&event(pid, b"getd", &tab_url(d, wid)), deadline) {
            Ok(Some(url)) => tabs.push((wid, text(&url).unwrap_or_default())),
            Ok(None) => tabs.push((0, String::new())),
            // The process went away or the time is up: the read fails.
            Err(code) if matches!(status_of(code), Status::NotRunning | Status::Timeout | Status::Denied) => {
                return Err(status_of(code))
            }
            // One odd window (an empty tab, a settings window) loses only itself.
            Err(_) => tabs.push((0, String::new())),
        }
    }
    Ok(tabs)
}

/// The real browsers, through Apple Events.
pub struct AppleEvents;

impl Driver for AppleEvents {
    fn front(&mut self) -> Option<i32> {
        autoreleasepool(|_| {
            NSWorkspace::sharedWorkspace()
                .frontmostApplication()
                .map(|app| app.processIdentifier())
        })
    }

    fn read(&mut self, b: &Browser) -> Vec<Proc> {
        autoreleasepool(|_| {
            let apps = NSRunningApplication::runningApplicationsWithBundleIdentifier(&NSString::from_str(b.bundle_id));
            let pids: Vec<i32> = (0..apps.count())
                .map(|i| apps.objectAtIndex(i))
                .filter(|app| !app.isTerminated())
                .map(|app| app.processIdentifier())
                .filter(|&pid| pid > 0)
                .collect();
            pids.into_iter().map(|pid| (pid, read_pid(b.dialect, pid))).collect()
        })
    }

    fn write(&mut self, b: &Browser, pid: i32, wid: i64, seen: &str, target: &str) -> Result<(), Status> {
        autoreleasepool(|_| {
            let deadline = Instant::now() + TIMEOUT;
            let url = tab_url(b.dialect, wid);
            let now = send(&event(pid, b"getd", &url), deadline).map_err(status_of)?;
            // The user may have moved on since the read: change only that URL.
            if now.and_then(|d| text(&d)).as_deref() != Some(seen) {
                return Ok(());
            }
            send(&set_url(pid, b.dialect, wid, target), deadline).map(|_| ()).map_err(status_of)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::blocker::{Reason, BROWSERS};

    fn description(d: &NSAppleEventDescriptor) -> String {
        let s: Retained<NSString> = unsafe { msg_send![d, description] };
        s.to_string()
    }

    /// The event's target: its descriptor type and what it holds.
    fn target(e: &NSAppleEventDescriptor) -> (u32, String) {
        let addr: Retained<NSAppleEventDescriptor> = unsafe { msg_send![e, attributeDescriptorForKeyword: code(b"addr")] };
        let kind: u32 = unsafe { msg_send![&*addr, descriptorType] };
        (kind, description(&addr))
    }

    #[test]
    fn specifiers_are_object_specifiers() {
        for d in [Dialect::Chromium, Dialect::Safari] {
            for s in [window_ids(), tab_url(d, 41208290), tab_url(d, 1 << 40)] {
                let kind: u32 = unsafe { msg_send![&*s, descriptorType] };
                assert_eq!(kind, code(b"obj "));
            }
        }
    }

    #[test]
    fn events_go_to_the_pid_and_hold_no_url_but_the_blocked_page() {
        let pid = 4242;
        for b in &BROWSERS {
            let read = event(pid, b"getd", &window_ids());
            let tab = event(pid, b"getd", &tab_url(b.dialect, 7));
            let set = set_url(pid, b.dialect, 7, &Reason::Focus.url());
            for e in [&read, &tab, &set] {
                // By process id, not by bundle id or name.
                let (kind, held) = target(e);
                assert_eq!(kind, code(b"kpid"));
                assert!(held.contains(&format!("[pid={pid}]")), "{held}");
                let text = description(e);
                assert!(!text.contains(b.bundle_id), "{text}");
                assert!(!text.contains(b.name), "{text}");
            }
            for e in [&read, &tab] {
                assert!(!description(e).contains("://"));
            }
            // The set carries the blocked page and nothing else of a URL.
            let text = description(&set);
            assert_eq!(text.matches("://").count(), 1, "{text}");
            assert!(text.contains("hupomnemata.fly.dev/hupo/blocked.html#focus"));
        }
    }

    #[test]
    fn the_dialects_read_their_own_tab() {
        assert!(description(&tab_url(Dialect::Chromium, 7)).contains("acTa"));
        assert!(description(&tab_url(Dialect::Safari, 7)).contains("cTab"));
        assert!(description(&tab_url(Dialect::Safari, 7)).contains("pURL"));
    }

    #[test]
    fn a_pid_that_is_not_running_fails_without_launching() {
        // pid 0x7fff_fff0 is never a process: the event fails, nothing opens.
        let r = read_pid(Dialect::Chromium, 0x7fff_fff0);
        assert_eq!(r, Err(Status::NotRunning));
    }
}
