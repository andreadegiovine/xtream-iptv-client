import { createCategoriesPage, toggleId, flipRange } from '../../src/ui/pages/categoriesPage.js';
import { FocusManager } from '../../src/ui/focus/FocusManager.js';
import { Action } from '../../src/core/input.js';

jest.mock('../../src/services/catalogQuery.js', () => ({
  listCategories: async (db, type) => (type === 'movie' ? [{ id: 'c1', name: 'Action' }, { id: 'c2', name: 'Drama' }, { id: 'c3', name: 'Horror' }] : [{ id: 's1', name: 'Kids' }]),
}));
jest.mock('../../src/services/catalogSync.js', () => ({ markStale: jest.fn(async () => undefined) }));

const tick = async (n = 5) => {
  for (let i = 0; i < n; i += 1) await Promise.resolve();
};

function setup(excludedAtStart = []) {
  const saved = new Map([['p1:movie', excludedAtStart]]);
  const ctx = {
    focus: new FocusManager(),
    active: { get: async () => ({ provider: { id: 'p1' }, db: {} }) },
    settings: {
      getExcluded: async (id, type) => new Set(saved.get(`${id}:${type}`) || []),
      setExcluded: jest.fn(async (id, type, list) => saved.set(`${id}:${type}`, list)),
    },
    catalog: { getState: () => ({ running: false }), start: jest.fn() },
    rebuildCatalog: jest.fn(async () => undefined),
    providers: { listActive: async () => [{ id: 'p1' }], getActiveId: async () => 'p1' },
    notices: { info: jest.fn(), success: jest.fn(), error: jest.fn() },
    dialogs: { choose: jest.fn(async () => 'series') },
  };
  const page = createCategoriesPage(ctx, {});
  document.body.appendChild(page.el);
  return { ctx, page, saved };
}

test('pure helpers: toggling and flipping a range', () => {
  expect(Array.from(toggleId(new Set(['a']), 'a'))).toEqual([]);
  expect(Array.from(flipRange(new Set(['b']), ['a', 'b', 'c'], 2, 0)).sort()).toEqual(['a', 'c']);
});

test('a category hidden with OK is saved 2 s later and the catalog is worked out again (no download)', async () => {
  jest.useFakeTimers();
  const s = setup();
  s.page.mount();
  await tick(20);
  const rows = s.page.el.querySelectorAll('.cat-row');
  expect(rows.length).toBe(3);
  expect(s.page.el.querySelector('.skeleton-row, .skeleton')).toBeNull();
  s.ctx.focus.handle(Action.DOWN); // Action
  s.ctx.focus.handle(Action.ENTER);
  expect(rows[0].classList.contains('hidden')).toBe(true);
  jest.advanceTimersByTime(2000);
  await tick(20);
  expect(s.ctx.settings.setExcluded).toHaveBeenCalledWith('p1', 'movie', ['c1']);
  expect(s.ctx.rebuildCatalog).toHaveBeenCalledWith(['movie'], { providerId: 'p1' });
  expect(s.ctx.catalog.start).not.toHaveBeenCalled(); // only hidden: nothing to download
  s.page.destroy && s.page.destroy();
  jest.useRealTimers();
});

test('a category shown again: the type is downloaded again; multiple selection flips a range and Back cancels it', async () => {
  jest.useFakeTimers();
  const s = setup(['c2']);
  s.page.mount();
  await tick(20);
  const rows = () => s.page.el.querySelectorAll('.cat-row');
  expect(rows()[1].classList.contains('hidden')).toBe(true);
  s.ctx.focus.handle(Action.DOWN);
  s.ctx.focus.handle(Action.DOWN);
  s.ctx.focus.handle(Action.ENTER); // Drama shown again
  jest.advanceTimersByTime(2000);
  await tick(30);
  expect(s.ctx.catalog.start).toHaveBeenCalledWith({ types: ['movie'], force: true, only: 'p1' });
  // Multiple selection: on, from Action to Horror, then Back cancels.
  s.ctx.focus.focus('categoriesMulti', 0);
  s.ctx.focus.handle(Action.ENTER);
  s.ctx.focus.focus('categories', 1);
  s.ctx.focus.handle(Action.ENTER);
  s.ctx.focus.handle(Action.DOWN);
  s.ctx.focus.handle(Action.DOWN);
  expect(Array.from(rows()).map((r) => r.classList.contains('hidden'))).toEqual([true, true, true]);
  expect(s.page.onBack()).toBe(true);
  expect(Array.from(rows()).map((r) => r.classList.contains('hidden'))).toEqual([false, false, false]);
  expect(s.page.onBack()).toBe(false);
  s.page.destroy && s.page.destroy();
  jest.useRealTimers();
});
