# Design

## Context

The popover's CSP allows no YouTube connection or image, and it stays that way. The shell already opens fixed URLs with `/usr/bin/open` (`open_dashboard`), and `sound.rs` owns every Spotify script.

## Decisions

- **Store the video id, not the link.** A pasted link is accepted only when it is `https` on `youtube.com`, `www.youtube.com`, `m.youtube.com` or `youtu.be` and names one video. Only its 11-character id is kept.
- **The shell builds the address.** `stretch_open(id)` checks the id again and opens `https://www.youtube.com/watch?v=<id>`. No text from the web view reaches `open` except those 11 characters.
- **The pause is queued on the sound worker**, the one thread that runs `osascript`, with the guarded pause script: a closed Spotify is not launched, a paused one is not touched.
- **A breathing session that had paused Spotify forgets it** when a video opens, so its end does not start music over the video.
- **One list per Mac** in `localStorage['hup:mb:stretch']`, beside the other menu bar settings. No key means the six starting videos; an emptied list stays empty.
- **A collapsed row.** The popover is at its height cap, so the list opens on demand. In a full popover the Today or Scratchpad panel gives way first, down to two lines, then the list shrinks and scrolls.

## Data model impact

None on the server. One new `localStorage` key.

## Risks

A block group that covers `youtube.com` still blocks the video. The blocker is not changed.
