# Custom Actions Not Moving Mail to Target Folder

**Type:** Bug fix  
**Priority:** High  
**Status:** COMPLETE  
**Created:** 2026-07-03

## Problem

Custom actions defined in `custom-actions.json` (e.g. `marketing` → `Marketing`
folder) were marking emails as read but leaving them in INBOX instead of moving
them to the configured folder.

## Root Cause

`loadCustomActions()` called `registerAction()`, which silently skips actions
that already exist in memory. If a custom action was registered without a
`moveToFolder` (e.g. manual JSON edit while the server was running, or an
incomplete first load), later reloads from disk — including `get_actions` —
never updated the in-memory definition.

Secondary issues:

- `messageMove` used the configured folder name verbatim instead of resolving
  the canonical IMAP path from `LIST` (case/path mismatches on Yahoo).
- `mark_read` ran before `messageMove`, so a failed move left emails read but
  still in INBOX.

## Acceptance Criteria

- [x] Reloading `custom-actions.json` updates existing custom action definitions
- [x] Custom actions with a `folder` field move mail to that folder
- [x] `process_known_senders` reloads custom actions before applying
- [x] Move runs before mark-read to avoid partial application
- [x] Unit tests cover upsert reload and marketing action move path
