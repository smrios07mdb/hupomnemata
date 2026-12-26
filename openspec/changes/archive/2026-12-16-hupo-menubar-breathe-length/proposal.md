# Proposal

## Why

The breathing session length could only be 3, 5 or 10 minutes, and only in Settings. Changing it at the moment of breathing took Settings, a choice that was often not the wanted one, and a way back.

## What Changes

- The length is any whole number of minutes from 1 to 60, the range the shell already accepts.
- One stepper (−, the value, +) edits it in three places: the reminder panel, a `Breathe` row under the focus header when no reminder shows, and Settings › Meditation, where it replaces the 3 / 5 / 10 choice.
- The `Breathe` row has a `Start` button, the same action as ⌥⇧M.

Out of scope: a length for one session only, the shell, the server, the web app.

ROADMAP.md: none. This is a Hupomnemata-only change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `hupo-menubar`: the breathing length is set in 1-minute steps from the popover.
