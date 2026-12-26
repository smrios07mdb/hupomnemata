---
title: Site blocking
summary: Groups of sites the Hupomnemata menu bar blocks on your Mac during focus, on a schedule or after a daily allowance, kept on the server.
audience: developer
section: Contributing
specs: [hupo-site-block-groups]
screens: []
order: 92
---
# Site blocking

This page exists only in the Hupomnemata fork (`HUPOMNEMATA.md`). A **block group** is a list of sites the Hupomnemata menu bar blocks on your Mac. You edit groups in the menu bar's **Settings › Blocking**; the server keeps them, so they are backed up and exported with everything else.

## What a group holds

- A **name**, 1 to 80 characters.
- Up to 200 **sites**, one domain each, such as `example.com`. A domain also blocks its subdomains (`news.example.com`), never a lookalike (`notexample.com`). Domains are stored in lower case; a leading `www.` is kept as you type it.
- **Enabled**: a switched-off group blocks nothing.
- Up to three **triggers**. A group blocks while any of its triggers is on:
  - **Block during focus**: while a focus session runs in the menu bar.
  - **Block on a schedule**: on the chosen weekdays, from a start time to an end time. A start after the end runs past midnight (22:00 to 06:00); the two cannot be equal.
  - **Daily allowance**: 1 to 1440 minutes a day on the group's sites, then blocked until the next day.

An account holds at most 50 groups.

## Where blocking happens

On the Mac. The menu bar reads the groups when you sign in, when it starts, when you open its popover, every 5 minutes and after each change it makes, and it keeps the last list it read. Offline, it keeps blocking with that list. The minutes used toward an allowance are counted on the Mac and never sent to the server. A blocked tab goes to `/hupo/blocked.html` on your server, which says why (`#focus`, `#schedule` or `#limit`) and runs no script.

Block groups are stored in plain text, even on an account with [end-to-end encryption](e2ee.md): the menu bar cannot encrypt them.

## REST API

All routes need a session or a token. A `read` or `agent` token can read groups and cannot change them (403 `insufficient_scope`). JSON fields are camelCase.

| Method | Path | Does |
| --- | --- | --- |
| GET | `/api/v1/block-groups` | `{"blockGroups": [...]}`, the live groups by position |
| POST | `/api/v1/block-groups` | create; `name` is required, everything else has a default (enabled, no trigger, Monday to Friday 09:00–17:00, 30 minutes, last position). Honours `Idempotency-Key`: a repeat answers 200 with the same group |
| GET | `/api/v1/block-groups/{id}` | one group |
| PATCH | `/api/v1/block-groups/{id}` | change the fields sent, checked against the whole group |
| DELETE | `/api/v1/block-groups/{id}` | 204; the group leaves the list and stays in the export as a tombstone |

A group is `{id, name, domains, enabled, blockInFocus, blockOnSchedule, dailyLimitOn, scheduleDays, scheduleFrom, scheduleTo, dailyLimitMinutes, position, createdAt, updatedAt}`; `scheduleDays` are ISO weekdays, 1 (Monday) to 7 (Sunday). A value out of range answers 400 `invalid_input` with `error.field` naming the field, the 51st group 422 `limit_reached`, another account's or a deleted group 404.

Each field converges on its own, last writer wins: two devices that change different fields of one group both keep their change.

`GET /api/v1/export` carries the groups as `block-groups`, deleted ones as tombstones, and importing your own export restores them with their ids, also into an encrypted account. The import holds them to the same limits: it reports a group with a value out of range as an error, and skips new groups past the 50th. There is no MCP tool for block groups yet; one comes with the Krisp plan after P10.
