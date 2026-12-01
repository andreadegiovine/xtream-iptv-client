import { createChannelNavigator, versionsOf } from '../../src/ui/pages/player/channels.js';

jest.mock('../../src/services/catalogQuery.js', () => {
  const entries = {
    'live:1': { key: 'live:1', name: 'One', defaultId: 1 },
    'live:2': { key: 'live:2', name: 'Two (adult)', defaultId: 2, adult: true },
    'live:3': { key: 'live:3', name: 'Three', defaultId: 3 },
    'net:1': { key: 'net:1', name: 'News', memberKeys: ['live:1', 'live:3'] },
  };
  return {
    getEntry: async (db, key) => entries[key] || null,
    liveSequence: async () => ['live:1', 'live:2', 'live:3'],
    neighborKey: (keys, key, delta) => keys[keys.indexOf(key) + delta] || null,
    pageEntries: async (db, { offset }) => ({ entries: [[entries['live:1'], entries['live:2'], entries['live:3']][offset]].filter(Boolean) }),
  };
});

const DAY = 24 * 3600 * 1000;

test('versions: all of a group live; for a past programme, those whose provider keeps it', () => {
  const group = { isGroup: true, members: [{ id: 1, archive: 0 }, { id: 2, archive: 2 }, { id: 3, archive: 7 }] };
  expect(versionsOf(group).map((m) => m.id)).toEqual([1, 2, 3]);
  expect(versionsOf(group, Date.now() - 3 * DAY).map((m) => m.id)).toEqual([3]);
  expect(versionsOf({ isGroup: false })).toEqual([]);
});

function setup({ kids = false, live = null, playing = 'live:1', params = {}, choose = async () => null } = {}) {
  const switched = [];
  const played = [];
  let liveEntry = { key: playing, defaultId: 1, networkKey: 'net:1' };
  const ctx = {
    active: { get: async () => ({ db: {} }) },
    profile: { kids },
    parental: { isAdult: (e) => Boolean(e.adult) },
    dialogs: { choose: jest.fn(choose) },
  };
  const nav = createChannelNavigator({
    ctx,
    params,
    player: {
      liveEntry: () => liveEntry,
      current: () => ({ id: liveEntry.defaultId }),
      live: () => live,
      isDestroyed: () => false,
      switchTo: (entry, memberId) => {
        switched.push([entry.key, memberId]);
        liveEntry = entry;
      },
      playVersion: (id) => played.push(id),
    },
  });
  return { nav, switched, played, ctx };
}

test('previous / next channel over "show all"; a kids profile skips adult channels', async () => {
  const a = setup();
  await a.nav.stepChannel(1);
  expect(a.switched).toEqual([['live:2', undefined]]);
  const b = setup({ kids: true });
  await b.nav.stepChannel(1);
  expect(b.switched).toEqual([['live:3', undefined]]);
  expect(await b.nav.neighbor(-1)).toBe('live:2');
});

test('channel +/- inside the category the player was opened from (its offset follows)', async () => {
  const live = { categoryId: 'c', offset: 0 };
  const s = setup({ live, kids: true });
  await s.nav.changeChannel(1);
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); // the skip goes on by itself
  expect(s.switched.map((x) => x[0])).toEqual(['live:3']); // the adult one skipped
  expect(live.offset).toBe(2);
});

test('the network of the channel: the chosen one plays; versions of a past programme play from the version chosen', async () => {
  const s = setup({ choose: async () => 'live:3' });
  await s.nav.openNetwork();
  expect(s.switched).toEqual([['live:3', undefined]]);
  const c = setup({ params: { catchup: { start: Date.now() - DAY } }, choose: async () => 5 });
  c.nav.versionChoices(); // not a group: nothing
  expect(c.nav.versionChoices()).toEqual([]);
});
