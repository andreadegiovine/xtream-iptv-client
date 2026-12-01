import { buildCells, hostOf, ProviderAction, linesModel } from '../../src/ui/pages/providersPage.js';

const providers = [
  { id: 'a', name: 'A', baseUrl: 'http://one.example:8080', username: 'u' },
  { id: 'b', name: 'B', baseUrl: 'https://two.example/path', username: 'v' },
];

describe('providers list', () => {
  test('per provider its toggle and three actions; under an active one its table buttons; then "add"', () => {
    const cells = buildCells(providers, ['b']);
    expect(cells.map((c) => c.action)).toEqual([
      ProviderAction.USE, ProviderAction.CATEGORIES, ProviderAction.EDIT, ProviderAction.REMOVE,
      ProviderAction.USE, ProviderAction.CATEGORIES, ProviderAction.EDIT, ProviderAction.REMOVE,
      ProviderAction.REFRESH_LISTS, ProviderAction.REMOVE_LISTS,
      ProviderAction.ADD,
    ]);
    expect(cells.map((c) => c.line)).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 3]);
  });

  test('the toggle says whether the provider is active; several can be', () => {
    const cells = buildCells(providers, ['a', 'b']);
    expect(cells.filter((c) => c.action === ProviderAction.USE).map((c) => c.on)).toEqual([true, true]);
    expect(cells.filter((c) => c.action === ProviderAction.REFRESH_LISTS)).toHaveLength(2);
    expect(buildCells(providers, 'a').filter((c) => c.action === ProviderAction.USE).map((c) => c.on)).toEqual([true, false]);
  });

  test('with no provider only "add" remains', () => {
    expect(buildCells([], null)).toEqual([{ action: ProviderAction.ADD, line: 0, col: 0 }]);
  });

  test('line navigation: Up / Down to the nearest column, Left / Right along a line', () => {
    const cells = buildCells(providers, ['b']);
    const model = linesModel(() => cells);
    expect(model.navigate('down', 2)).toEqual({ type: 'move', index: 6 }); // edit of A → edit of B
    expect(model.navigate('down', 7)).toEqual({ type: 'move', index: 9 }); // remove of B → the table's remove
    expect(model.navigate('right', 8)).toEqual({ type: 'move', index: 9 });
    expect(model.navigate('right', 9)).toEqual({ type: 'exit', dir: 'right' });
    expect(model.navigate('down', 9)).toEqual({ type: 'move', index: 10 }); // add
    expect(model.navigate('up', 10)).toEqual({ type: 'move', index: 8 });
  });

  test('hostOf hides scheme, path and credentials', () => {
    expect(hostOf('http://one.example:8080')).toBe('one.example:8080');
    expect(hostOf('https://two.example/path')).toBe('two.example');
  });
});

describe('the providers page', () => {
  const { createProvidersPage } = require('../../src/ui/pages/providersPage.js');
  const { FocusManager } = require('../../src/ui/focus/FocusManager.js');
  const tick = async (n = 10) => {
    for (let i = 0; i < n; i += 1) await Promise.resolve();
  };

  function setup() {
    let active = ['a'];
    const ctx = {
      focus: new FocusManager(),
      providers: {
        list: async () => providers,
        listActive: async () => providers.filter((p) => active.includes(p.id)),
        setActive: jest.fn(async (id, on) => {
          active = on ? active.concat(id) : active.filter((x) => x !== id);
          if (!active.length) active = [id];
          return active;
        }),
        remove: jest.fn(async () => undefined),
        getActive: async () => providers.find((p) => active.includes(p.id)) || null,
      },
      catalog: { readStatus: async () => ({ movie: { itemCount: 1200, categoryCount: 10, excludedCount: 2, lastSync: Date.now(), durationMs: 4000 } }), start: jest.fn(() => Promise.resolve()), cancel: jest.fn() },
      active: { release: jest.fn(), get: async () => null },
      catalogChanged: jest.fn(),
      epg: { maybeSync: jest.fn() },
      router: { push: jest.fn(), reset: jest.fn() },
      notices: { info: jest.fn(), success: jest.fn(), error: jest.fn() },
      dialogs: { confirm: jest.fn(async () => true) },
    };
    const page = createProvidersPage(ctx, {});
    document.body.appendChild(page.el);
    return { ctx, page };
  }

  test('the rows, the table of the active provider (counts, categories shown of all), the categories page', async () => {
    const s = setup();
    s.page.mount();
    await tick(20);
    expect(Array.from(s.page.el.querySelectorAll('.provider-name')).map((n) => n.textContent)).toEqual(['A', 'B']);
    expect(s.page.el.querySelectorAll('.provider-table').length).toBe(1);
    expect(s.page.el.querySelector('.provider-table').textContent).toContain('1,200');
    expect(s.page.el.querySelector('.provider-meta').textContent).toBe('one.example:8080 · u');
    s.ctx.focus.focus('providers', 1); // categories of A
    s.ctx.focus.handle('enter');
    await tick();
    expect(s.ctx.router.push).toHaveBeenCalledWith('categories', { providerId: 'a', section: 'provider' });
    s.page.destroy();
  });

  test('a second provider switched on: leaving the page makes the catalog again with both', async () => {
    const s = setup();
    s.page.mount();
    await tick(20);
    s.ctx.focus.focus('providers', 6); // the toggle of B (after A's four buttons and the two of its table)
    expect(s.page.el.querySelectorAll('.provider-toggle')[1].classList.contains('focused')).toBe(true);
    s.ctx.focus.handle('enter');
    await tick(30);
    expect(s.ctx.providers.setActive).toHaveBeenCalledWith('b', true);
    expect(s.page.el.querySelectorAll('.provider-table').length).toBe(2);
    s.page.destroy();
    await tick(30);
    expect(s.ctx.active.release).toHaveBeenCalled();
    expect(s.ctx.catalog.start).toHaveBeenCalled();
  });
});
