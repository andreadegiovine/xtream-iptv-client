import { createGenreIndex } from '../../src/services/genreIndex.js';

jest.mock('../../src/services/derivedStore.js', () => ({ bumpGenresRev: jest.fn(async () => undefined) }));
jest.mock('../../src/services/genreBackfill.js', () => ({ runGenreBackfillForProvider: jest.fn(async ({ phase }) => (phase === 'genres' ? 3 : 0)) }));

const settle = async () => {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
};

/** A worker that says "ready", then answers "done" with `done[phase]` (or waits when `hold` is true). */
function fakeWorkers({ done = {}, hold = false, failBeforeReady = false } = {}) {
  const made = [];
  const createWorker = () => {
    const worker = {
      messages: [],
      terminated: false,
      postMessage(message) {
        worker.messages.push(message);
        if (message.op === 'start' && !hold) setTimeout(() => worker.onmessage({ data: { event: 'done', done: done[message.phase] || 0 } }), 0);
      },
      terminate() {
        worker.terminated = true;
      },
    };
    made.push(worker);
    setTimeout(() => {
      if (failBeforeReady) worker.onerror({ message: 'cannot start' });
      else worker.onmessage({ data: { event: 'ready' } });
    }, 0);
    return worker;
  };
  return { createWorker, made, phases: () => made.map((w) => (w.messages.find((m) => m.op === 'start') || {}).phase) };
}

const active = {
  get: async () => ({
    provider: { id: 'p1', type: 'xtream', baseUrl: 'http://h', username: 'u', password: 'p' },
    active: [{ id: 'p1' }, { id: 'p2', slot: 2, baseUrl: 'http://h2', username: 'u2', password: 'p2' }],
    db: {},
  }),
};

test('with a TMDB key: the download, then its genres and ratings; the provider is not asked for genres or people', async () => {
  const workers = fakeWorkers({ done: { tmdb: 5 } });
  const index = createGenreIndex({ active, getTmdbKey: () => 'k', getLanguage: () => 'it', createWorker: workers.createWorker });
  const done = await index.backfill();
  expect(done).toBe(5);
  expect(workers.phases()).toEqual(['tmdb', 'restore', 'ratings']);
  const start = workers.made[0].messages.find((m) => m.op === 'start');
  expect(start).toMatchObject({ tmdbKey: 'k', language: 'it', force: false, provider: { id: 'p1' } });
  expect(start.others).toEqual([{ id: 'p2', slot: 2, type: 'xtream', baseUrl: 'http://h2', username: 'u2', password: 'p2' }]);
  expect(workers.made.every((w) => w.terminated)).toBe(true);
});

test('nothing changed since the last run: no genres or ratings worked out again; markDirty asks for them', async () => {
  const workers = fakeWorkers();
  const index = createGenreIndex({ active, getTmdbKey: () => 'k', createWorker: workers.createWorker });
  await index.backfill();
  workers.made.length = 0;
  await index.backfill();
  expect(workers.phases()).toEqual(['tmdb']);
  index.markDirty();
  workers.made.length = 0;
  await index.backfill();
  expect(workers.phases()).toEqual(['tmdb', 'restore', 'ratings']);
});

test('without TMDB: the provider is asked for genres, then for people', async () => {
  const workers = fakeWorkers({ done: { genres: 7 } });
  const index = createGenreIndex({ active, createWorker: workers.createWorker });
  expect(await index.backfill()).toBe(7);
  expect(workers.phases()).toEqual(['genres', 'people']);
});

test('a worker that cannot start: the work runs on the main thread', async () => {
  const { runGenreBackfillForProvider } = require('../../src/services/genreBackfill.js');
  runGenreBackfillForProvider.mockClear();
  const workers = fakeWorkers({ failBeforeReady: true });
  const index = createGenreIndex({ active, createWorker: workers.createWorker });
  expect(await index.findGenres()).toBe(3);
  expect(runGenreBackfillForProvider).toHaveBeenCalledWith(expect.objectContaining({ phase: 'genres' }));
});

test('busy (a sync) or the user browsing: the worker is paused, resumed afterwards; stop ends the run', async () => {
  jest.useFakeTimers();
  let busy = true;
  const workers = fakeWorkers({ hold: true });
  const index = createGenreIndex({ active, createWorker: workers.createWorker, isBusy: () => busy });
  const run = index.findGenres();
  await settle();
  jest.advanceTimersByTime(1);
  await settle();
  const worker = workers.made[0];
  expect(worker.messages.map((m) => m.op)).toEqual(['start', 'pause']); // paused at once: busy
  busy = false;
  jest.advanceTimersByTime(4000);
  expect(worker.messages[worker.messages.length - 1].op).toBe('resume');
  index.hold('ui', true);
  expect(worker.messages[worker.messages.length - 1].op).toBe('pause');
  index.hold('ui', false);
  jest.advanceTimersByTime(800);
  expect(worker.messages[worker.messages.length - 1].op).toBe('resume');
  index.stop();
  jest.useRealTimers();
  expect(await run).toBe(0);
  expect(worker.terminated).toBe(true);
});

test('no active provider: nothing runs; the lists are empty', async () => {
  const workers = fakeWorkers();
  const index = createGenreIndex({ active: { get: async () => null }, createWorker: workers.createWorker });
  expect(await index.findGenres()).toBe(0);
  expect(workers.made).toHaveLength(0);
  expect(await index.list('movie')).toEqual([]);
  expect(await index.entryKeys('movie', 'drama')).toEqual([]);
  expect(await index.countWithGenres()).toBe(0);
  expect((await index.counts('movie')).size).toBe(0);
});

test('the remote in use: the genre search waits, then goes on', async () => {
  jest.useFakeTimers();
  const workers = fakeWorkers({ hold: true });
  const index = createGenreIndex({ active, createWorker: workers.createWorker });
  const run = index.findGenres();
  await settle();
  jest.advanceTimersByTime(1);
  await settle();
  const worker = workers.made[0];
  index.hold('user', true);
  expect(worker.messages[worker.messages.length - 1].op).toBe('pause');
  index.hold('user', false);
  expect(worker.messages[worker.messages.length - 1].op).toBe('resume');
  index.stop();
  jest.useRealTimers();
  await run;
});
