const RETRY_MS = 5000;

/**
 * Tells when the device goes offline or comes back: `onChange(online)` fires at every change (and once at the start when the device is
 * already offline). Returns a function that stops watching.
 * The browser's own word (`navigator.onLine`, the `online` / `offline` events) is not enough: some WebViews (Fire TV) keep saying offline
 * after the connection is back and never send `online`. So `probe` (a real request, resolves true when something answers) is asked before
 * telling that the device is offline, then every `retryMs` while it is, and when the app comes back to the screen.
 */
export function watchConnectivity({ win = window, onChange, probe = () => Promise.resolve(false), retryMs = RETRY_MS }) {
  const isOnline = () => !win.navigator || win.navigator.onLine !== false;
  const doc = win.document;
  let online = true; // what was told last
  let round = 0; // the check under way: an event, or a newer check, makes its answer void
  let timer = null;

  function tell(value) {
    round += 1;
    clearTimeout(timer);
    timer = null;
    if (!value) timer = setTimeout(check, retryMs);
    if (online === value) return;
    online = value;
    onChange(value);
  }

  function check() {
    if (isOnline()) {
      tell(true);
      return;
    }
    round += 1;
    const mine = round;
    clearTimeout(timer);
    Promise.resolve()
      .then(probe)
      .catch(() => false)
      .then((answered) => {
        if (mine === round) tell(answered === true || isOnline());
      });
  }

  const up = () => tell(true);
  const back = () => {
    if (!online && !doc.hidden) check();
  };
  win.addEventListener('online', up);
  win.addEventListener('offline', check);
  if (doc) doc.addEventListener('visibilitychange', back);
  if (!isOnline()) check();
  return () => {
    round += 1;
    clearTimeout(timer);
    win.removeEventListener('online', up);
    win.removeEventListener('offline', check);
    if (doc) doc.removeEventListener('visibilitychange', back);
  };
}

/** A `probe`: true when `url` answers (whatever it answers) within `timeoutMs`; nothing is read from the cache. */
export function createProbe({ url, timeoutMs = 4000, fetchImpl = (...args) => fetch(...args) }) {
  return () => {
    let timer = null;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
    const request = fetchImpl(`${url}?t=${Date.now()}`, { cache: 'no-store', mode: 'no-cors' }).then(() => true, () => false);
    return Promise.race([request, timeout]).then((answered) => {
      clearTimeout(timer);
      return answered;
    });
  };
}
