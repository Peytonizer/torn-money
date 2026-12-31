// Keeps a phone's screen on while something long is running. Phones pause web pages once they lock.
let wanted = false;
let lock = null;

async function apply() {
  if (wanted && !lock && document.visibilityState === 'visible') {
    try {
      const got = await navigator.wakeLock?.request('screen');
      if (!got) return;
      lock = got;
      // The browser drops the lock whenever the page is hidden.
      got.addEventListener('release', () => { if (lock === got) lock = null; });
    } catch {
      return; // refused, for example in low power mode: the check still resumes later
    }
  }
  if (!wanted && lock) {
    const held = lock;
    lock = null;
    await held.release();
  }
}

export function keepAwake(on) {
  wanted = on;
  apply();
}

document.addEventListener('visibilitychange', apply);
