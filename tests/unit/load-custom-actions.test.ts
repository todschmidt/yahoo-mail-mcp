import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadCustomActions } from '../../src/rules/config.js';
import {
  applyAction,
  getActionTable,
  registerAction,
  resetCustomActions,
  resetKnownFolders,
} from '../../src/imap/operations.js';
import { createMockImapClient } from '../setup.js';
import { createMockMessage } from '../fixtures/emails.js';
import type { ImapFlow } from 'imapflow';

beforeEach(() => {
  resetCustomActions();
  resetKnownFolders();
});

describe('loadCustomActions upsert', () => {
  it('updates an existing in-memory action when folder is added on disk', () => {
    registerAction('marketing', { markRead: true, flag: false });
    expect(getActionTable().marketing?.moveToFolder).toBeUndefined();

    const dir = mkdtempSync(join(tmpdir(), 'yahoo-mail-actions-'));
    const configPath = join(dir, 'custom-actions.json');
    writeFileSync(configPath, JSON.stringify({
      marketing: { folder: 'Marketing', mark_read: true, flag: false },
    }, null, 2));

    loadCustomActions(configPath);

    expect(getActionTable().marketing).toMatchObject({
      moveToFolder: 'Marketing',
      markRead: true,
      flag: false,
      builtIn: false,
    });
  });

  it('skips custom actions with no folder field', () => {
    const dir = mkdtempSync(join(tmpdir(), 'yahoo-mail-actions-'));
    const configPath = join(dir, 'custom-actions.json');
    writeFileSync(configPath, JSON.stringify({
      broken: { mark_read: true, flag: false },
    }, null, 2));

    const loaded = loadCustomActions(configPath);
    expect(loaded).toBe(0);
    expect(getActionTable().broken).toBeUndefined();
  });

  it('marketing action moves mail to Marketing folder', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'yahoo-mail-actions-'));
    const configPath = join(dir, 'custom-actions.json');
    writeFileSync(configPath, JSON.stringify({
      marketing: { folder: 'Marketing', mark_read: true, flag: false },
    }, null, 2));
    loadCustomActions(configPath);

    const mockClient = createMockImapClient([
      createMockMessage({ uid: 501, from_address: 'promo@brand-example.com' }),
    ]);

    const result = await applyAction(mockClient as unknown as ImapFlow, 501, 'marketing');
    expect(result.success).toBe(true);
    expect(result.operations_performed).toContain('moved_to_Marketing');
    expect(result.operations_performed).toContain('marked_read');
    expect(mockClient._movedMessages.get(501)).toBe('Marketing');
  });

  it('resolves canonical folder path from IMAP LIST (case mismatch)', async () => {
    registerAction('marketing', { moveToFolder: 'Marketing', markRead: true });

    const mockClient = createMockImapClient([
      createMockMessage({ uid: 502, from_address: 'promo@brand-example.com' }),
    ]);
    mockClient._folders.set('marketing', []);

    const result = await applyAction(mockClient as unknown as ImapFlow, 502, 'marketing');
    expect(result.success).toBe(true);
    expect(mockClient._movedMessages.get(502)).toBe('marketing');
  });
});
