# Proposal

## Why

Stretching between focus sessions means leaving the menu bar, finding a video in YouTube and pausing the music by hand.

## What Changes

- A `Stretch` row in the popover, under `Breathe`, opens a short list of videos with name and length. One click on a video opens it on YouTube in the default browser.
- Six follow-along videos to start with, about 5, 10 and 20 minutes.
- Settings › Stretch adds a video (link and name, length optional), reorders and removes, with Undo.
- Opening a video pauses Spotify. Nothing starts it again by itself.

Out of scope: a player inside the app, thumbnails, the breathing breaks, the content security policy, the web app, the server.

ROADMAP.md: none. This is a Hupomnemata-only change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `hupo-menubar`: stretching videos are listed in the popover and edited in Settings.
