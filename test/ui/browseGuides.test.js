import { createBrowseGuides, programmesOfGenre, scheduledProgrammes } from '../../src/ui/pages/browse/guides.js';

jest.mock('../../src/services/guideIndex.js', () => ({
  readGuideIndex: async () => [
    { key: 'live:1', epgChannelId: 'one' },
    { key: 'live:2', epgChannelId: 'two' },
    { key: 'live:3', epgChannelId: 'three' },
  ],
}));

test('genre programmes: only those of the category; scheduled programmes of a channel as the guide draws them', () => {
  const list = [{ title: 'A', categories: ['Sport'] }, { title: 'B', categories: ['News'] }, { title: 'C' }];
  expect(programmesOfGenre(list, 'sport').map((p) => p.title)).toEqual(['A']);
  const scheduled = [{ channelId: 'one', start: 1, stop: 2, title: 'X', entryKey: 'live:1' }, { channelId: 'two', start: 3, stop: 4, title: 'Y' }];
  expect(scheduledProgrammes(scheduled, 'one')).toEqual([{ start: 1, stop: 2, title: 'X' }]);
});

function setup() {
  let layout = { hidden: [], order: [] };
  const counts = new Map();
  const reloads = [];
  const ctx = {
    epg: {
      channelsWithGuide: jest.fn(async () => new Set(['one', 'three'])),
      programmesBetween: async (ids) => new Map(ids.map((id) => [id, [{ start: 1, stop: 2, title: `${id} sport`, categories: ['Sport'] }]])),
    },
    guideLayout: { read: async () => layout, save: async (id, next) => { layout = next; } },
    schedules: { list: async () => [] },
    openEntry: jest.fn(),
  };
  const guide = { reload: async (options) => reloads.push(options) };
  const guides = createBrowseGuides({
    ctx,
    type: 'live',
    page: {
      db: () => ({}),
      providerId: () => 'p1',
      byKeys: async (keys) => keys.map((key) => ({ key })),
      timeFormat: () => '24h',
      genreRowKeys: () => ['live:2', 'live:3'],
      isScheduled: () => false,
      guide: () => guide,
      setCount: (key, n) => counts.set(key, n),
      section: 'live',
    },
  });
  return { ctx, guides, counts, reloads, layout: () => layout };
}

test('guide rows: only the channels with programmes, read once until the guide is downloaded again', async () => {
  const s = setup();
  expect((await s.guides.guideList()).map((r) => r.key)).toEqual(['live:1', 'live:3']);
  await s.guides.guideList();
  expect(s.ctx.epg.channelsWithGuide).toHaveBeenCalledTimes(1);
  s.guides.forget();
  await s.guides.guideList();
  expect(s.ctx.epg.channelsWithGuide).toHaveBeenCalledTimes(2);
});

test('the guides of the views are made with their rows (whole guide, genre, scheduled)', async () => {
  const s = setup();
  const whole = s.guides.make('guide', 0);
  const genre = s.guides.make('epgGenre:sport');
  const scheduled = s.guides.make('scheduled');
  [whole, genre, scheduled].forEach((g) => expect(g.el).toBeTruthy());
  [whole, genre, scheduled].forEach((g) => g.destroy && g.destroy());
});
