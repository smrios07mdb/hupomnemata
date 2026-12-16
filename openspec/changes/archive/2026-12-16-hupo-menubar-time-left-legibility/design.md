# Design

- Two tokens next to the bloom tokens: `--bo-left-ink` (light `--ink-2`, dark `--ink`) and `--bo-left-halo` (a text shadow in `--bg`, wider in dark).
- `.bo-left` uses them. Nothing else in the overlay changes. The values are not tuned: if the contrast check fails, the change is reported, not adjusted.
