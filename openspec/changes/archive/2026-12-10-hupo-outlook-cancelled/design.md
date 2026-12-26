# Design

The rule lives in the fork-only `internal/calfeed/hupo_cancelled.go` (`hupoMarkOutlookCancelled`). `Fetch` calls it once, after `ReadCalendar` and before `ExpandContext`; that call is the only upstream edit and the monthly upstream merge keeps it.

The rule marks `Event.Cancelled` instead of dropping the event in `ReadCalendar`'s filter: dropping a cancelled override would bring back the series' original occurrence, while a marked override is removed by `ExpandContext` exactly as a `STATUS:CANCELLED` one is.

The rule needs both signals. Outlook sets `TRANSP:TRANSPARENT` (and `X-MICROSOFT-CDO-BUSYSTATUS:FREE`) on every cancelled meeting; a busy event titled `Canceled:` may be a real meeting someone named that way.

Stored occurrences change at the next successful fetch. A `304 Not Modified` keeps the old ones until the feed changes.
