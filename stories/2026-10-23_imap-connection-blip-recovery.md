# Story: Recover from IMAP network blips

**Type:** Bug fix
**Priority:** High
**Status:** COMPLETE
**Created:** 2026-10-23

## Problem

A network blip emits `error` on the ImapFlow socket (`read ECONNRESET`). Nothing listens for that event, so Node treats it as an unhandled error and the MCP process exits. The next tool call never gets a chance to open a new connection.

## Acceptance criteria

- An `ECONNRESET` (and similar socket errors) on the live IMAP client is logged and does not exit the process.
- The dead client is dropped. The next `getConnection()` opens a new session.
- Transient connect failures are retried. Authentication failures are not.
- `closeConnection()` does not throw when the socket is already gone.
- Unit tests cover the error event, a retried connect, and an authentication failure.
