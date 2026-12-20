import { extensionFor, sniffImage } from './naming';

export interface FetchedImage {
  data: Uint8Array<ArrayBuffer>;
  type: string;
  ext: string;
}

/** One request's outcome, for hosts that ask clients to report how their servers did. */
export interface FetchAttempt {
  url: string;
  success: boolean;
  bytes: number;
  ms: number;
  cached: boolean;
}

const RETRIES = 3;
/** A stalled connection would otherwise hold its worker (and the job) forever. */
const TIMEOUT_MS = 60_000;
const MAX_RETRY_AFTER_MS = 60_000;

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(timer), reject(signal.reason)), { once: true });
  });

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfterMs?: number,
  ) {
    super(`HTTP ${status}`);
  }
}

/** Delay a Retry-After header asks for (seconds or an HTTP date), capped at a minute. */
export function retryAfterMs(header: string | null, now = Date.now()): number | undefined {
  if (!header?.trim()) return undefined;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now;
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), MAX_RETRY_AFTER_MS) : undefined;
}

async function fetchOnce(url: string, signal?: AbortSignal, onAttempt?: (a: FetchAttempt) => void): Promise<FetchedImage> {
  const start = performance.now();
  let cached = false;
  try {
    const image = await request(url, signal, (c) => (cached = c));
    onAttempt?.({ url, success: true, bytes: image.data.length, ms: Math.round(performance.now() - start), cached });
    return image;
  } catch (err) {
    if (!signal?.aborted) onAttempt?.({ url, success: false, bytes: 0, ms: Math.round(performance.now() - start), cached });
    throw err;
  }
}

async function request(url: string, signal: AbortSignal | undefined, setCached: (c: boolean) => void): Promise<FetchedImage> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const res = await fetch(url, { credentials: 'include', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  setCached(/^HIT/i.test(res.headers.get('x-cache') ?? ''));
  if (!res.ok) throw new HttpError(res.status, retryAfterMs(res.headers.get('retry-after')));
  const type = res.headers.get('content-type') ?? '';
  if (/^text\/html/i.test(type)) throw new Error('Got an HTML page instead of an image');
  const data = new Uint8Array(await res.arrayBuffer());
  if (data.length === 0) throw new Error('Empty response');
  const sniffed = sniffImage(data);
  return {
    data,
    type: sniffed?.type ?? (type.split(';')[0] || 'application/octet-stream'),
    ext: sniffed?.ext ?? extensionFor(type, url),
  };
}

/**
 * Try each URL with exponential backoff (or the server's Retry-After); throws the last error when all fail.
 * Aborting `signal` stops at once, mid-request or mid-wait.
 */
export async function fetchImage(
  urls: string[],
  signal?: AbortSignal,
  onAttempt?: (a: FetchAttempt) => void,
): Promise<FetchedImage> {
  let lastError: unknown;
  for (const url of urls) {
    for (let attempt = 0; attempt < RETRIES; attempt++) {
      try {
        return await fetchOnce(url, signal, onAttempt);
      } catch (err) {
        if (signal?.aborted) throw err;
        lastError = err;
        const http = err instanceof HttpError ? err : undefined;
        // 4xx other than 429 will not get better by retrying the same URL.
        if (http && http.status >= 400 && http.status < 500 && http.status !== 429) break;
        if (attempt < RETRIES - 1) await sleep(http?.retryAfterMs ?? 500 * 2 ** attempt, signal);
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
