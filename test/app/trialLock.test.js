import { startTrialLock } from '../../src/app/trialLock.js';

test('the lock shows when the trial ends (the player closed first) and goes once activated; the countdown is refreshed', async () => {
  jest.useFakeTimers();
  let onChange = null;
  let status = { state: 'trial' };
  const licensing = {
    onChange: (fn) => { onChange = fn; },
    check: jest.fn(async () => undefined),
    refresh: jest.fn(async () => undefined),
    status: () => status,
  };
  const lock = { el: document.createElement('div'), show: jest.fn(async () => undefined), hide: jest.fn() };
  const router = { current: { name: 'player' }, back: jest.fn() };
  const host = document.createElement('div');
  const timer = startTrialLock({ lock, licensing, router, host, everyMs: 1000 });
  expect(host.contains(lock.el)).toBe(true);
  expect(licensing.check).toHaveBeenCalledTimes(1);
  onChange({ state: 'expired', key: 'K' });
  expect(router.back).toHaveBeenCalled();
  expect(lock.show).toHaveBeenCalled();
  onChange({ state: 'active', key: 'K' });
  expect(lock.hide).toHaveBeenCalled();
  jest.advanceTimersByTime(1000);
  expect(licensing.refresh).toHaveBeenCalledTimes(1);
  status = { state: 'pending' };
  jest.advanceTimersByTime(1000);
  expect(licensing.check).toHaveBeenCalledTimes(2);
  clearInterval(timer);
  jest.useRealTimers();
});
