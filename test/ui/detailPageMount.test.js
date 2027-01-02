import { createDetailPage } from '../../src/ui/pages/detailPage.js';
import { FocusManager } from '../../src/ui/focus/FocusManager.js';

const entries = {
  'movie:1': { key: 'movie:1', type: 'movie', name: 'The Film', year: 2001, rating: 7.5, defaultId: 1, members: [{ id: 1 }], categoryIds: ['c1'] },
  'movie:2': { key: 'movie:2', type: 'movie', name: 'Pinocchio', tmdbId: 9, year: 2022, defaultId: 2, members: [{ id: 2, tags: ['4K', 'ITA'] }, { id: 3, tags: ['FHD'] }], categoryIds: ['c1'] },
  'movie:3': { key: 'movie:3', type: 'movie', name: 'Pinocchio', year: 2022, defaultId: 4, members: [{ id: 4, tags: ['4K', 'ITA'] }], categoryIds: ['c1'] },
  'series:6': { key: 'series:6', type: 'series', name: 'Two Cuts', defaultId: 6, members: [{ id: 6, tags: ['ITA'] }, { id: 7, tags: ['4K'] }], categoryIds: ['c1'] },
  'series:5': { key: 'series:5', type: 'series', name: 'The Show', year: 2010, defaultId: 5, members: [{ id: 5 }], categoryIds: ['c1'] },
};
jest.mock('../../src/services/catalogQuery.js', () => ({
  getEntry: async (db, key) => entries[key] || null,
  listCategories: async () => [{ id: 'c1', name: 'Drama' }],
  listNetworks: async () => [],
  createMergeSearch: () => ({}),
}));
jest.mock('../../src/services/peopleIndex.js', () => ({ ...jest.requireActual('../../src/services/peopleIndex.js'), writePeople: async () => undefined }));

const settle = async () => {
  for (let i = 0; i < 40; i += 1) await Promise.resolve();
};

function makeCtx({ series = async () => ({}), vod = async () => ({}) } = {}) {
  const pushed = [];
  return {
    pushed,
    focus: new FocusManager(),
    active: { get: async () => ({ provider: { id: 'p1', name: 'Prov' }, db: {}, providers: [] }) },
    favorites: { has: async () => false, toggle: jest.fn(async () => true) },
    collections: { list: async () => [] },
    details: { series: jest.fn(series), vod: jest.fn(vod) },
    watch: { recentForEntry: async () => [], get: async () => null },
    router: { push: (name, params) => pushed.push([name, params]), back: jest.fn() },
    notices: { info: jest.fn(), success: jest.fn(), error: jest.fn() },
    dialogs: { choose: jest.fn(async () => null) },
    profile: { admin: false },
    catalogChanged: jest.fn(),
    openEntry: jest.fn(),
  };
}

function mount(ctx, entryKey) {
  const page = createDetailPage(ctx, { entryKey, section: 'movie' });
  document.body.appendChild(page.el);
  page.mount();
  return page;
}

test('a film: title, meta, plot, category chip; the loading look goes once the details are there; Play opens the player', async () => {
  const ctx = makeCtx({ vod: async () => ({ plot: 'A plot.', genre: 'Drama', cast: 'Ann, Bob', director: 'Dee', duration: 6000 }) });
  const page = mount(ctx, 'movie:1');
  await settle();
  expect(page.el.querySelector('.detail-title').textContent).toBe('The Film');
  expect(page.el.querySelector('.detail-meta').textContent).toContain('2001');
  expect(page.el.querySelector('.detail-plot').textContent).toBe('A plot.');
  expect(page.el.classList.contains('loading')).toBe(false);
  expect(page.el.textContent).toContain('Drama');
  ctx.focus.focus('detailActions', 0);
  ctx.focus.handle('enter');
  await settle();
  expect(ctx.pushed[0][0]).toBe('player');
  page.destroy();
  page.el.remove();
});

test('a series: the episodes of the season that plays next', async () => {
  const seasons = [1, 2].map((season) => ({ season, episodes: [1, 2, 3].map((n) => ({ id: season * 10 + n, season, number: n, title: `E${n}`, ext: 'mkv' })) }));
  const ctx = makeCtx({ series: async () => ({ plot: 'Show plot', seasons, episodeCount: 6 }) });
  const page = mount(ctx, 'series:5');
  await settle();
  expect(page.el.querySelectorAll('.card.episode').length).toBe(3);
  expect(page.el.querySelector('.detail-meta').textContent).toContain('2 seasons');
  page.destroy();
  page.el.remove();
});

test('details that do not arrive: asked three times, then "could not be read" with Retry, which asks again', async () => {
  jest.useFakeTimers();
  let fail = true;
  const seasons = [{ season: 1, episodes: [{ id: 11, season: 1, number: 1, title: 'E1', ext: 'mkv' }] }];
  const ctx = makeCtx({
    series: async () => {
      if (fail) throw new Error('provider down');
      return { seasons, episodeCount: 1 };
    },
  });
  const page = mount(ctx, 'series:5');
  await settle();
  jest.advanceTimersByTime(2500);
  await settle();
  jest.advanceTimersByTime(5000);
  await settle();
  expect(ctx.details.series).toHaveBeenCalledTimes(3);
  expect(page.el.querySelector('.detail-retry')).not.toBeNull();
  expect(page.el.querySelectorAll('.card.episode').length).toBe(0);
  fail = false;
  ctx.focus.focus('detailRetry', 0);
  ctx.focus.handle('enter');
  await settle();
  expect(page.el.querySelectorAll('.card.episode').length).toBe(1);
  expect(page.el.querySelector('.detail-retry')).toBeNull();
  page.destroy();
  page.el.remove();
  jest.useRealTimers();
});

test('a film with a single file: what it is after the year, also when the title comes from TMDB; with several versions only in their list', async () => {
  const ctx = makeCtx();
  ctx.meta = { forEntry: async () => ({ title: 'Pinocchio by Guillermo', year: 2022 }) };
  const single = mount(ctx, 'movie:3');
  await settle();
  expect(single.el.querySelector('.detail-title').textContent).toBe('Pinocchio by Guillermo');
  expect(single.el.querySelector('.detail-meta').textContent).toMatch(/2022.*4K ITA/);
  single.destroy();
  single.el.remove();
  const grouped = mount(ctx, 'movie:2');
  await settle();
  expect(grouped.el.querySelector('.detail-meta').textContent).not.toContain('4K');
  expect(grouped.el.querySelector('.detail-version').textContent).toContain('4K ITA');
  grouped.destroy();
  grouped.el.remove();
});

/** The choices of versions, kept as the real store does. */
function versionsStub() {
  const saved = new Map();
  return {
    saved,
    save: jest.fn(async (providerId, key, id) => void saved.set(`${providerId}|${key}`, id)),
    memberOf: async (providerId, entry) => entry.members.find((m) => m.id === saved.get(`${providerId}|${entry.key}`)) || null,
  };
}
const pickVersion = async (ctx, id) => {
  ctx.dialogs.choose.mockImplementationOnce(async () => id);
  ctx.focus.focus('detailVersion', 0);
  ctx.focus.handle('enter');
  await settle();
};
const close = (page) => {
  page.destroy();
  page.el.remove();
};

test('a film: the version chosen is kept; the page opened again is on it and plays it', async () => {
  const ctx = makeCtx();
  ctx.versions = versionsStub();
  let page = mount(ctx, 'movie:2');
  await settle();
  expect(page.el.querySelector('.detail-version').textContent).toContain('4K ITA');
  await pickVersion(ctx, 3);
  expect(ctx.versions.save).toHaveBeenCalledWith('p1', 'movie:2', 3);
  close(page);
  page = mount(ctx, 'movie:2');
  await settle();
  expect(page.el.querySelector('.detail-version').textContent).toContain('#3 · FHD');
  ctx.focus.focus('detailActions', 0);
  ctx.focus.handle('enter');
  await settle();
  expect(ctx.pushed[0][1].playlist[0].id).toBe(3);
  close(page);
});

test('a series with several versions: each has its episodes; the one chosen is kept for all of them', async () => {
  const episodes = (id) => ({ seasons: [{ season: 1, episodes: [1, 2].map((n) => ({ id: id * 100 + n, season: 1, number: n, title: `V${id} E${n}`, ext: 'mkv' })) }], episodeCount: 2 });
  const ctx = makeCtx({ series: async (id) => episodes(id) });
  ctx.versions = versionsStub();
  let page = mount(ctx, 'series:6');
  await settle();
  expect(page.el.querySelector('.card.episode').textContent).toContain('V6 E1');
  await pickVersion(ctx, 7);
  expect(page.el.querySelector('.card.episode').textContent).toContain('V7 E1');
  close(page);
  page = mount(ctx, 'series:6');
  await settle();
  expect(page.el.querySelector('.card.episode').textContent).toContain('V7 E1');
  ctx.focus.focus('detailEpisodes', 1);
  ctx.focus.handle('enter');
  await settle();
  expect(ctx.pushed[0][1]).toMatchObject({ index: 1, playlist: [{ id: 701 }, { id: 702 }] });
  close(page);
});

test('a version chosen while the first one is still loading: its episodes stay when the late answer comes', async () => {
  let late;
  const one = (id) => ({ seasons: [{ season: 1, episodes: [{ id, season: 1, number: 1, title: `V${id}`, ext: 'mkv' }] }], episodeCount: 1 });
  const ctx = makeCtx({ series: (id) => (id === 6 ? new Promise((resolve) => { late = () => resolve(one(6)); }) : Promise.resolve(one(7))) });
  const page = mount(ctx, 'series:6');
  await settle();
  await pickVersion(ctx, 7);
  late();
  await settle();
  expect(page.el.querySelector('.card.episode').textContent).toContain('V7');
  close(page);
});
