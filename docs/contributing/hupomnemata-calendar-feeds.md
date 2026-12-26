---
title: Hupomnemata calendar feeds
summary: Which Outlook events the Hupomnemata fork hides in subscribed calendars, why, and where the code is.
audience: developer
section: Contributing
specs: [hupo-calendar-feeds]
screens: []
order: 92
---
# Hupomnemata calendar feeds

This page exists only in the Hupomnemata fork (`HUPOMNEMATA.md`). Outlook's published calendars keep a cancelled meeting without `STATUS:CANCELLED`: it stays confirmed, renamed `Canceled: …` and shown as free.

In calendar feeds only, an event that is free (`TRANSP:TRANSPARENT`) and whose title, trimmed, starts with `Canceled:` or `Cancelled:` in any case is treated as cancelled and hidden, series instances included. A busy event with that title stays. CalDAV calendar sync is unchanged.

The rule is `hupoMarkOutlookCancelled` in `internal/calfeed/hupo_cancelled.go`, called by one line in `Fetch` (`internal/calfeed/fetch.go`) before expansion. An upstream merge must keep that line.
