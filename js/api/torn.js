import { BACKGROUND_PER_MINUTE, REQUESTS_PER_MINUTE, TORN_API } from '../config.js';

export class TornApiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'TornApiError';
    this.code = code;
  }
}

// Codes that mean the key itself is no good. Torn may ban an IP that keeps sending bad keys, so
// these stop the client until a new key is set. 2 incorrect, 10 owner in federal jail,
// 13 disabled through inactivity, 18 paused.
const DEAD_KEY_CODES = new Set([2, 10, 13, 18]);
const RATE_LIMIT_CODE = 5;
const WINDOW_MS = 60_000;
const REQUEST_TIMEOUT_MS = 30_000;

/** Dependencies are injectable so the throttle can be tested without waiting. */
export function createTornClient({
  fetch = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  let key = null;
  let deadError = null;
  let sent = [];
  let queue = Promise.resolve();

  // Turns are taken one at a time, so parallel callers cannot all see the same free slot.
  function takeSlot() {
    const turn = queue.then(async () => {
      for (;;) {
        sent = sent.filter((time) => now() - time < WINDOW_MS);
        if (sent.length < REQUESTS_PER_MINUTE) break;
        await sleep(WINDOW_MS - (now() - sent[0]) + 50);
      }
      sent.push(now());
    });
    queue = turn.catch(() => {});
    return turn;
  }

  async function send(path, params) {
    if (!key) throw new TornApiError(1, 'Add your Torn API key in Settings first.');
    if (deadError) throw deadError;
    await takeSlot();
    if (deadError) throw deadError;
    const usedKey = key;
    const query = new URLSearchParams(params).toString();
    const response = await fetch(`${TORN_API}${path}${query ? `?${query}` : ''}`, {
      // A header rather than a query parameter keeps the key out of URLs and logs.
      headers: { Authorization: `ApiKey ${usedKey}` },
      // A phone waking up can be left with a request that never answers.
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const body = await response.json();
    if (body.error) { // Torn reports errors with HTTP 200
      const error = new TornApiError(body.error.code, `Torn says: ${body.error.error}`);
      if (DEAD_KEY_CODES.has(error.code) && usedKey === key) deadError = error;
      throw error;
    }
    return body;
  }

  async function request(path, params = {}) {
    try {
      return await send(path, params);
    } catch (error) {
      if (error.code !== RATE_LIMIT_CODE) throw error;
      await sleep(WINDOW_MS);
      return send(path, params);
    }
  }

  return {
    setKey(value) {
      key = value || null;
      deadError = null;
    },
    hasKey: () => Boolean(key),
    request,
    /** Waits outside the queue until traffic is light, so it never holds up a click. */
    async requestInBackground(path, params) {
      for (;;) {
        sent = sent.filter((time) => now() - time < WINDOW_MS);
        if (sent.length < BACKGROUND_PER_MINUTE) return request(path, params);
        await sleep(1000);
      }
    },
  };
}

export const torn = createTornClient();
