import { createLicenseLock, pollDelay, FAST_POLL_MS, SLOW_POLL_MS, FAST_WINDOW_MS } from '../../src/ui/license/licenseLock.js';
import { Action } from '../../src/core/input.js';

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

test('pollDelay: often in the first minutes, seldom after', () => {
  expect(pollDelay(0)).toBe(FAST_POLL_MS);
  expect(pollDelay(FAST_WINDOW_MS - 1)).toBe(FAST_POLL_MS);
  expect(pollDelay(FAST_WINDOW_MS)).toBe(SLOW_POLL_MS);
});

test('the lock screen asks often while someone is there, then every few minutes; a key brings the frequent checks back', async () => {
  jest.useFakeTimers();
  let clock = 0;
  const licensing = { check: jest.fn(async () => undefined), payUrl: async () => 'https://lic.example/pay?key=ABCD-EFGH-JKMN' };
  const lock = createLicenseLock({ licensing, exit: () => undefined, now: () => clock });
  const advance = async (ms) => {
    clock += ms;
    jest.advanceTimersByTime(ms);
    await flush();
  };
  await lock.show({ state: 'expired', key: 'ABCD-EFGH-JKMN' });
  await advance(FAST_POLL_MS);
  expect(licensing.check).toHaveBeenCalledTimes(1);
  // The fast window: 10 minutes at 20 s.
  for (let i = 0; i < 40; i += 1) await advance(FAST_POLL_MS);
  const fastCalls = licensing.check.mock.calls.length;
  expect(fastCalls).toBeGreaterThanOrEqual(29);
  expect(fastCalls).toBeLessThanOrEqual(31);
  // Afterwards: one check in 5 minutes.
  await advance(SLOW_POLL_MS);
  const slowCalls = licensing.check.mock.calls.length;
  expect(slowCalls - fastCalls).toBeLessThanOrEqual(2);
  await advance(SLOW_POLL_MS - 1000);
  expect(licensing.check.mock.calls.length).toBe(slowCalls);
  // A key: a check at once, then every 20 s again.
  lock.handle(Action.LEFT);
  await flush();
  expect(licensing.check.mock.calls.length).toBe(slowCalls + 1);
  await advance(FAST_POLL_MS);
  expect(licensing.check.mock.calls.length).toBe(slowCalls + 2);
  // Hidden: no more checks.
  lock.hide();
  await advance(SLOW_POLL_MS * 3);
  expect(licensing.check.mock.calls.length).toBe(slowCalls + 2);
  jest.useRealTimers();
});
