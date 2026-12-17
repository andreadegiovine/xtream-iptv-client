import { createPersonPage } from '../../src/ui/pages/personPage.js';
import { FocusManager } from '../../src/ui/focus/FocusManager.js';

const entries = {
  'movie:t10': { key: 'movie:t10', type: 'movie', name: 'Film One', added: 2, defaultId: 10 },
  'series:t20': { key: 'series:t20', type: 'series', name: 'Show Two', added: 1, defaultId: 20 },
  'movie:30': { key: 'movie:30', type: 'movie', name: 'Film By Name', added: 3, defaultId: 30 },
};
jest.mock('../../src/services/catalogQuery.js', () => ({ getEntry: async (db, key) => entries[key] || null }));
jest.mock('../../src/services/peopleIndex.js', () => ({
  titlesByName: async (db, role, name) => (name === 'Ann Actor' && role === 'cast' ? [{ key: 'movie:30' }] : []),
}));

const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

function setup(params, { tmdb = null } = {}) {
  const favorites = { list: new Set() };
  const ctx = {
    focus: new FocusManager(),
    active: { get: async () => ({ provider: { id: 'p' }, db: {} }) },
    tmdb,
    favorites: {
      hasPerson: async (p) => favorites.list.has(p.name),
      togglePerson: jest.fn(async (p) => {
        if (favorites.list.has(p.name)) favorites.list.delete(p.name);
        else favorites.list.add(p.name);
        return favorites.list.has(p.name);
      }),
      refreshPerson: jest.fn(async () => undefined),
    },
    notices: { success: jest.fn(), error: jest.fn() },
    openEntry: jest.fn(),
    details: { vod: async () => ({}), series: async () => ({}) },
  };
  const page = createPersonPage(ctx, params);
  document.body.appendChild(page.el);
  page.mount();
  return { ctx, page };
}

afterEach(() => {
  document.body.innerHTML = '';
});

test('a person from TMDB: name, roles, facts and biography; their films and series of the catalog in rows; the heart', async () => {
  const tmdb = {
    enabled: true,
    person: async () => ({
      id: 7,
      name: 'Ann Actor',
      department: 'Acting',
      birthday: '1970-05-01',
      placeOfBirth: 'Rome',
      biography: 'A long life on stage.',
      credits: [
        { type: 'movie', tmdbId: 10, role: 'Hero' },
        { type: 'series', tmdbId: 20, role: 'Villain' },
        { type: 'movie', tmdbId: 99, role: 'Not in the catalog' },
      ],
    }),
  };
  const s = setup({ kind: 'person', id: 7, name: 'Ann Actor' }, { tmdb });
  await settle();
  expect(s.page.el.querySelector('.detail-title').textContent).toBe('Ann Actor');
  expect(s.page.el.querySelector('.person-bio').textContent).toBe('A long life on stage.');
  expect(s.page.el.querySelector('.person-facts').textContent).toContain('Rome');
  expect(s.page.el.classList.contains('loading')).toBe(false);
  const titles = Array.from(s.page.el.querySelectorAll('.card-title')).map((n) => n.textContent);
  expect(titles).toEqual(expect.arrayContaining(['Film One', 'Show Two', 'Film By Name']));
  expect(titles).not.toContain('Not in the catalog');
  expect(s.page.el.textContent).toContain('Hero');
  s.ctx.focus.focus('personHeader', 0);
  s.ctx.focus.handle('enter'); // the heart
  await settle();
  expect(s.ctx.favorites.togglePerson).toHaveBeenCalledWith(expect.objectContaining({ kind: 'person', id: 7, name: 'Ann Actor' }));
  expect(s.ctx.notices.success).toHaveBeenCalled();
  s.page.destroy();
});

test('without TMDB: only the name; the titles whose provider details name the person', async () => {
  const s = setup({ kind: 'person', id: null, name: 'Ann Actor' });
  await settle();
  expect(Array.from(s.page.el.querySelectorAll('.card-title')).map((n) => n.textContent)).toEqual(['Film By Name']);
  expect(s.page.el.querySelector('.person-bio').textContent).toBe('');
  s.page.destroy();
});

test('a company with nothing in the catalog: its counts and "No titles of the catalog"', async () => {
  const tmdb = { enabled: true, company: async () => ({ id: 3, name: 'Big Studio', description: 'Makes films.', credits: [] }) };
  const s = setup({ kind: 'company', id: 3, name: 'Big Studio' }, { tmdb });
  await settle();
  expect(s.page.el.querySelector('.detail-meta').textContent).toMatch(/0 movies/i);
  expect(s.page.el.textContent).toContain('No titles of the catalog');
  expect(s.page.el.querySelector('.detail-poster').classList.contains('company-logo')).toBe(true);
  s.page.destroy();
});
