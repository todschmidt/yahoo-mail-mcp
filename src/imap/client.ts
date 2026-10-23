import { ImapFlow } from 'imapflow';
import { logger } from '../utils/logger.js';
import { ImapConnectionError, AuthenticationError } from '../utils/errors.js';

export interface ImapClientConfig {
  host: string;
  port: number;
  email: string;
  appPassword: string;
  opDelayMs: number;
}

const CONNECT_ATTEMPTS = 3;
const TRANSIENT_CODES = new Set([
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'ETIMEOUT',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EAI_AGAIN',
  'ECONNABORTED',
]);

let client: ImapFlow | null = null;
let clientConfig: ImapClientConfig | null = null;

export function getClientConfig(): ImapClientConfig {
  return {
    host: process.env.IMAP_HOST || 'imap.mail.yahoo.com',
    port: parseInt(process.env.IMAP_PORT || '993', 10),
    email: process.env.YAHOO_EMAIL || '',
    appPassword: process.env.YAHOO_APP_PASSWORD || '',
    opDelayMs: parseInt(process.env.IMAP_OP_DELAY_MS || '200', 10),
  };
}

function errorCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object' || !('code' in err)) {
    return undefined;
  }
  const code = (err as { code?: unknown }).code;
  return code == null ? undefined : String(code);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isAuthenticationError(err: unknown): boolean {
  const msg = errorMessage(err);
  return msg.includes('auth') || msg.includes('AUTH') || msg.includes('credentials') || msg.includes('LOGIN');
}

function isTransientConnectionError(err: unknown): boolean {
  const code = errorCode(err);
  if (code && TRANSIENT_CODES.has(code)) {
    return true;
  }
  return /ECONNRESET|ETIMEDOUT|EPIPE|socket hang up|Unexpected close/i.test(errorMessage(err));
}

function watchConnection(flow: ImapFlow): void {
  // ImapFlow emits `error` for socket resets. With no listener, Node exits.
  flow.on('error', (err: NodeJS.ErrnoException) => {
    logger.warn(
      { code: err.code, message: err.message },
      'IMAP connection dropped',
    );
    if (client === flow) {
      client = null;
    }
  });

  flow.on('close', () => {
    if (client === flow) {
      client = null;
      logger.warn('IMAP connection closed');
    }
  });
}

function createFlow(cfg: ImapClientConfig): ImapFlow {
  const flow = new ImapFlow({
    host: cfg.host,
    port: cfg.port,
    secure: true,
    auth: {
      user: cfg.email,
      pass: cfg.appPassword,
    },
    logger: false,
  });
  watchConnection(flow);
  return flow;
}

function releaseFlow(flow: ImapFlow): void {
  if (client === flow) {
    client = null;
  }
  try {
    flow.close();
  } catch {
    // The socket is already gone after a reset.
  }
}

export async function getConnection(config?: ImapClientConfig): Promise<ImapFlow> {
  if (client?.usable) {
    return client;
  }
  if (client) {
    releaseFlow(client);
  }

  const cfg = config || clientConfig || getClientConfig();
  clientConfig = cfg;

  let lastError: unknown;
  for (let attempt = 1; attempt <= CONNECT_ATTEMPTS; attempt++) {
    const flow = createFlow(cfg);
    try {
      await flow.connect();
      client = flow;
      logger.info({ attempt }, 'IMAP connection established');
      return flow;
    } catch (err: unknown) {
      releaseFlow(flow);
      lastError = err;
      if (isAuthenticationError(err)) {
        throw new AuthenticationError();
      }
      if (!isTransientConnectionError(err) || attempt === CONNECT_ATTEMPTS) {
        break;
      }
      logger.warn(
        { attempt, code: errorCode(err) },
        'IMAP connection failed, retrying',
      );
      await delay(cfg.opDelayMs * attempt);
    }
  }

  throw new ImapConnectionError(`IMAP connection failed: ${errorMessage(lastError)}`);
}

export async function delay(ms?: number): Promise<void> {
  const delayMs = ms ?? clientConfig?.opDelayMs ?? 200;
  if (delayMs > 0) {
    await new Promise(resolve => setTimeout(resolve, delayMs));
  }
}

export async function closeConnection(): Promise<void> {
  const current = client;
  client = null;
  if (!current) {
    return;
  }
  try {
    if (current.usable) {
      await current.logout();
      return;
    }
    current.close();
  } catch (err: unknown) {
    logger.warn({ code: errorCode(err) }, 'IMAP logout failed');
    try {
      current.close();
    } catch {
      // Already closed by the socket error.
    }
  }
}

export function resetClientState(): void {
  client = null;
  clientConfig = null;
}

export function setClient(c: ImapFlow): void {
  client = c;
}
