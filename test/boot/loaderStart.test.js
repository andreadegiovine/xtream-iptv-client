/**
 * The start of the app by the loader (src/boot/loader.js) with the slots of a desktop install: the package's files, a version kept,
 * the trial of an update (confirmed, failed by an error, by the watchdog or by a missing file), a trial left unconfirmed by the last
 * start, the files of the version in use gone.
 */
const loader = require('../../src/boot/loader.js');

const { keys } = loader;
const OPTIONS = { shell: '5.0.0', autoupdate: true, js: ['js/main.js'], css: ['css/main.css'] };
const ORIGIN = window.location.origin;

let slots;
let writes;
let removed;

/** The two slots on "disk", served at <origin>/__slot/<slot>/slot.json as the desktop app does. */
function setSlots(a, b) {
  slots = { a, b };
  writes = [];
  removed = [];
  window.xtreamDesktop = {
    slots: {
      write: jest.fn(async (slot, path, bytes) => {
        writes.push({ slot, path, text: new TextDecoder().decode(bytes) });
      }),
      remove: jest.fn(async (slot) => {
        removed.push(slot);
      }),
    },
  };
  global.fetch = jest.fn(async (url) => {
    const match = /\/__slot\/([ab])\/slot\.json$/.exec(String(url));
    const meta = match ? slots[match[1]] : null;
    return { ok: Boolean(meta), json: async () => meta };
  });
}

const scripts = () => Array.from(document.querySelectorAll('script[src]')).map((s) => s.getAttribute('src'));
const styles = () => Array.from(document.querySelectorAll('link[rel=stylesheet]')).map((l) => l.getAttribute('href'));
const flush = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

beforeAll(() => {
  const util = require('util');
  if (!global.TextEncoder) global.TextEncoder = util.TextEncoder;
  if (!global.TextDecoder) global.TextDecoder = util.TextDecoder;
});

// jsdom cannot reload the page: it reports the attempt as "Not implemented: navigation". A failed trial reloads: counted here.
let reloads = 0;
beforeEach(() => {
  reloads = 0;
  jest.spyOn(console, 'error').mockImplementation((err) => {
    if (/Not implemented: navigation/.test(String((err && err.message) || err))) reloads += 1;
    else throw new Error(String(err));
  });
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  localStorage.clear();
  delete window.__XI_RESCUE__;
  delete window.__XI_SLOTS__;
});

afterEach(() => {
  console.error.mockRestore();
  delete window.xtreamDesktop;
  jest.useRealTimers();
});

test('a package without updates (or without a place to keep them) starts its own files', async () => {
  setSlots({ version: '9.0.0', state: 'ok' }, null);
  loader.start({ ...OPTIONS, autoupdate: false });
  expect(scripts()).toEqual(['js/main.js']);
  expect(styles()).toEqual(['css/main.css']);
  expect(window.__XI_SLOTS__).toBeUndefined();
});

test('nothing kept: the package; a kept version newer than the package: its files', async () => {
  setSlots(null, null);
  loader.start(OPTIONS);
  await flush();
  expect(scripts()).toEqual(['js/main.js']);
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  setSlots(null, { version: '5.1.0', state: 'ok' });
  loader.start(OPTIONS);
  await flush();
  expect(scripts()).toEqual([`${ORIGIN}/__slot/b/js/main.js`]);
  expect(styles()).toEqual([`${ORIGIN}/__slot/b/css/main.css`]);
  expect(window.__XI_BUNDLE__).toBe('5.1.0');
  expect(window.__XI_SLOTS__.running()).toBe('b');
  expect(window.__XI_SLOTS__.free()).toBe('a');
  expect(window.__XI_SLOTS__.onTrial()).toBe(false);
});

test('a kept version not newer than the package (a newer package was installed) is removed', async () => {
  setSlots({ version: '4.9.0', state: 'ok' }, null);
  loader.start(OPTIONS);
  await flush();
  expect(removed).toEqual(['a']);
  expect(scripts()).toEqual(['js/main.js']);
});

test('an update on trial, confirmed by the app: kept as the version that works, the other slot emptied', async () => {
  setSlots({ version: '5.2.0', state: 'trial', files: ['js/main.js'], savedAt: 1 }, { version: '5.1.0', state: 'ok' });
  loader.start(OPTIONS);
  await flush();
  const api = window.__XI_SLOTS__;
  expect(scripts()).toEqual([`${ORIGIN}/__slot/a/js/main.js`]);
  expect(api.onTrial()).toBe(true);
  expect(localStorage.getItem(keys.TRIAL_KEY)).toBe('a@5.2.0');
  await api.confirm();
  expect(api.onTrial()).toBe(false);
  expect(localStorage.getItem(keys.TRIAL_KEY)).toBeNull();
  const meta = JSON.parse(writes.find((w) => w.path === 'slot.json').text);
  expect(meta).toMatchObject({ version: '5.2.0', state: 'ok', files: ['js/main.js'] });
  expect(removed).toEqual(['b']);
});

test('an update on trial that throws: failed, its slot removed, the reason kept for the app', async () => {
  setSlots({ version: '5.2.0', state: 'trial', files: [] }, { version: '5.1.0', state: 'ok' });
  loader.start(OPTIONS);
  await flush();
  window.dispatchEvent(new ErrorEvent('error', { message: 'boom in 5.2.0' }));
  await flush();
  expect(removed).toContain('a');
  expect(JSON.parse(localStorage.getItem(keys.FAILED_KEY))).toMatchObject({ version: '5.2.0', reason: 'boom in 5.2.0' });
  expect(localStorage.getItem(keys.TRIAL_KEY)).toBeNull();
  expect(reloads).toBe(1); // started again, from the version that works
});

test('an update on trial that never confirms: the watchdog fails it', async () => {
  jest.useFakeTimers();
  setSlots({ version: '5.2.0', state: 'trial', files: [] }, null);
  loader.start(OPTIONS);
  await flush();
  expect(window.__XI_SLOTS__.onTrial()).toBe(true);
  jest.advanceTimersByTime(90000);
  await flush();
  expect(removed).toContain('a');
  expect(JSON.parse(localStorage.getItem(keys.FAILED_KEY)).reason).toMatch(/did not finish within 90 s/);
  expect(reloads).toBe(1);
});

test('an update on trial whose file does not load: failed', async () => {
  setSlots({ version: '5.2.0', state: 'trial', files: [] }, null);
  loader.start(OPTIONS);
  await flush();
  document.querySelector('script[src]').onerror();
  await flush();
  expect(removed).toContain('a');
  expect(JSON.parse(localStorage.getItem(keys.FAILED_KEY)).reason).toBe('a file of the update did not load');
});

test('the last start left a trial unconfirmed: removed and reported, the version that works starts', async () => {
  setSlots({ version: '5.2.0', state: 'trial', files: [] }, { version: '5.1.0', state: 'ok' });
  localStorage.setItem(keys.TRIAL_KEY, 'a@5.2.0');
  loader.start(OPTIONS);
  await flush();
  expect(removed).toEqual(['a']);
  expect(JSON.parse(localStorage.getItem(keys.FAILED_KEY))).toMatchObject({ version: '5.2.0', reason: 'the trial start did not finish' });
  expect(scripts()).toEqual([`${ORIGIN}/__slot/b/js/main.js`]);
  expect(window.__XI_SLOTS__.onTrial()).toBe(false);
});

test('the files of the version in use are gone: the package starts, telling the app why', async () => {
  setSlots(null, { version: '5.1.0', state: 'ok' });
  loader.start(OPTIONS);
  await flush();
  document.querySelector('script[src]').onerror();
  expect(scripts()).toContain('js/main.js');
  expect(styles()).toEqual(['css/main.css']); // the slot's stylesheet taken away
  expect(window.__XI_RESCUE__).toEqual({ version: '5.1.0', reason: 'the files of version 5.1.0 did not load' });
  expect(window.__XI_SLOTS__.running()).toBe('');
});

test('the slots cannot be read: the package starts', async () => {
  setSlots(null, null);
  global.fetch = jest.fn(() => Promise.reject(new Error('offline')));
  window.xtreamDesktop.slots.remove = jest.fn(() => Promise.reject(new Error('disk')));
  loader.start(OPTIONS);
  await flush();
  expect(scripts()).toEqual(['js/main.js']);
});
