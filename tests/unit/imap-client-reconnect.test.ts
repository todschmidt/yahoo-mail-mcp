import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const connectMock = vi.hoisted(() => vi.fn());

vi.mock('imapflow', () => {
  const { EventEmitter } = require('node:events') as typeof import('node:events');

  class ImapFlow extends EventEmitter {
    usable = false;

    constructor(_opts: unknown) {
      super();
    }

    async connect(): Promise<void> {
      await connectMock(this);
    }

    close(): void {
      this.usable = false;
      this.emit('close');
    }

    async logout(): Promise<void> {
      this.usable = false;
      this.emit('close');
    }
  }

  return { ImapFlow };
});

import { getConnection, resetClientState } from '../../src/imap/client.js';
import { AuthenticationError, ImapConnectionError } from '../../src/utils/errors.js';

const config = {
  host: 'imap.example.com',
  port: 993,
  email: 'user@example.com',
  appPassword: 'test-app-password',
  opDelayMs: 0,
};

function resetError(): NodeJS.ErrnoException {
  const err = new Error('read ECONNRESET') as NodeJS.ErrnoException;
  err.code = 'ECONNRESET';
  return err;
}

describe('IMAP connection recovery', () => {
  beforeEach(() => {
    connectMock.mockReset();
    resetClientState();
  });

  it('drops a connection after ECONNRESET and opens a new one', async () => {
    connectMock.mockImplementation(async (flow: EventEmitter & { usable: boolean }) => {
      flow.usable = true;
    });

    const first = await getConnection(config);
    const err = resetError();
    expect(() => first.emit('error', err)).not.toThrow();

    const second = await getConnection(config);
    expect(second).not.toBe(first);
    expect(connectMock).toHaveBeenCalledTimes(2);
  });

  it('retries a transient connect failure', async () => {
    connectMock
      .mockRejectedValueOnce(resetError())
      .mockImplementationOnce(async (flow: EventEmitter & { usable: boolean }) => {
        flow.usable = true;
      });

    const flow = await getConnection(config);
    expect(flow.usable).toBe(true);
    expect(connectMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry an authentication failure', async () => {
    connectMock.mockRejectedValueOnce(new Error('Invalid credentials'));

    await expect(getConnection(config)).rejects.toBeInstanceOf(AuthenticationError);
    expect(connectMock).toHaveBeenCalledTimes(1);
  });

  it('throws after repeated transient connect failures', async () => {
    connectMock.mockRejectedValue(resetError());

    await expect(getConnection(config)).rejects.toBeInstanceOf(ImapConnectionError);
    expect(connectMock).toHaveBeenCalledTimes(3);
  });

  it('reconnects after the server closes the socket', async () => {
    connectMock.mockImplementation(async (flow: EventEmitter & { usable: boolean }) => {
      flow.usable = true;
    });

    const first = await getConnection(config);
    first.emit('close');

    const second = await getConnection(config);
    expect(second).not.toBe(first);
    expect(connectMock).toHaveBeenCalledTimes(2);
  });
});
