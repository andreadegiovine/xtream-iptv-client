import { createSettingsPage } from '../../src/ui/pages/settingsPage.js';
import { FocusManager } from '../../src/ui/focus/FocusManager.js';
import { DEFAULT_SETTINGS } from '../../src/services/settings.js';
import { log } from '../../src/core/logger.js';

/** A service nobody set up in the test: every method resolves with nothing, every property is another such service. */
function stub(name = 'ctx') {
  // What a call gives: awaited, nothing; called again (an unsubscribe function), nothing.
  const result = () => undefined;
  result.then = (resolve) => resolve(null);
  const fn = function stubbed() {
    return result;
  };
  return new Proxy(fn, {
    get(target, prop) {
      if (prop === 'then' || typeof prop === 'symbol') return undefined;
      if (prop === 'enabled' || prop === 'kids') return false;
      if (!(prop in target)) target[prop] = stub(`${name}.${String(prop)}`);
      return target[prop];
    },
  });
}

const settle = async () => {
  for (let i = 0; i < 40; i += 1) await Promise.resolve();
};

function makeCtx({ admin = true } = {}) {
  const store = { ...DEFAULT_SETTINGS };
  const base = {
    focus: new FocusManager(),
    profile: { id: 'p', name: 'Me', admin, kids: false },
    settings: { get: async () => ({ ...store }), update: jest.fn(async (patch) => Object.assign(store, patch)), getExcluded: async () => new Set() },
    notices: { info: jest.fn(), success: jest.fn(), error: jest.fn(), warning: jest.fn() },
    dialogs: { choose: jest.fn(async () => null), confirm: jest.fn(async () => false) },
    profiles: { list: async () => [{ id: 'p', name: 'Me', admin: true }], current: () => ({ id: 'p' }) },
    genres: { counts: async () => new Map(), status: async () => ({}), onChange: () => () => undefined },
    operations: { list: () => [], onChange: () => () => undefined },
    jobs: { list: () => [], onChange: () => () => undefined },
    syncLog: { entries: () => [], onChange: () => () => undefined },
    titleInfo: { status: async () => ({}), onChange: () => () => undefined },
    epg: { status: async () => null, onUpdated: () => () => undefined },
    catalog: { getState: () => ({ running: false, types: {} }), onChange: () => () => undefined, readStatus: async () => ({}) },
    trakt: { enabled: false },
    updates: null,
    licensing: null,
    deviceSync: null,
  };
  const withStubs = (obj, name) =>
    new Proxy(obj, {
      get(target, prop) {
        if (prop in target || typeof prop === 'symbol' || prop === 'then') return target[prop];
        return stub(`${name}.${String(prop)}`);
      },
    });
  Object.keys(base).forEach((key) => {
    if (base[key] && typeof base[key] === 'object' && key !== 'focus' && key !== 'profile') base[key] = withStubs(base[key], key);
  });
  return new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      target[prop] = stub(String(prop));
      return target[prop];
    },
    has: () => true,
  });
}

test('Settings: the sub-pages listed in the sidebar, the first shown with its rows', async () => {
  const ctx = makeCtx();
  let page;
  try {
    page = createSettingsPage(ctx);
  } catch (err) {
    throw new Error(`settings page not built: ${err.message}\n${log.entries().map((e) => e.message).join('\n')}`);
  }
  document.body.appendChild(page.el);
  page.mount();
  await settle();
  const nav = Array.from(page.el.querySelectorAll('.settings-nav .browse-cat'));
  expect(nav.length).toBeGreaterThan(3);
  expect(nav[0].classList.contains('current')).toBe(true);
  const shown = Array.from(page.el.querySelectorAll('.settings-subpage')).filter((s) => s.style.display !== 'none');
  expect(shown.length).toBe(1);
  expect(shown[0].querySelectorAll('.list-row, [class*="row"]').length).toBeGreaterThan(0);
  page.destroy && page.destroy();
  page.el.remove();
});

test('Settings of a profile that is not the administrator: only its own pages', async () => {
  const admin = createSettingsPage(makeCtx());
  const limited = createSettingsPage(makeCtx({ admin: false }));
  const count = (page) => page.el.querySelectorAll('.settings-nav .browse-cat').length;
  expect(count(limited)).toBeLessThan(count(admin));
  expect(count(limited)).toBeGreaterThan(0);
});
