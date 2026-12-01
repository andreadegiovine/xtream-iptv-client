import { createSubscriptionWatch } from '../../src/app/subscriptionWatch.js';
import { AppError, ErrorCode } from '../../src/core/errors.js';

const DAY = 24 * 3600 * 1000;

function fakeNotices() {
  const shown = new Map();
  let next = 1;
  return {
    shown,
    show: jest.fn(({ type, message }) => {
      shown.set(next, { type, message });
      next += 1;
      return next - 1;
    }),
    update: jest.fn((id, message) => {
      if (!shown.has(id)) return false;
      shown.get(id).message = message;
      return true;
    }),
    close: jest.fn((id) => shown.delete(id)),
  };
}

test('ending soon: a warning; renewed on the provider: asked again, the notice goes', async () => {
  jest.useFakeTimers();
  let provider = { id: 'p', name: 'Prov', expiresAt: Date.now() + 3 * DAY };
  const providers = { getActive: async () => provider, update: jest.fn(async (id, patch) => { provider = { ...provider, ...patch }; }) };
  const notices = fakeNotices();
  const renewed = Date.now() + 300 * DAY;
  const watch = createSubscriptionWatch({ notices, providers, makeClient: () => ({ authenticate: async () => ({ user: { expiresAt: renewed } }) }) });
  watch.show(provider, { first: true });
  expect(notices.shown.size).toBe(1);
  expect([...notices.shown.values()][0].type).toBe('warning');
  await watch.ask();
  expect(providers.update).toHaveBeenCalledWith('p', { expiresAt: renewed });
  expect(notices.shown.size).toBe(0);
  jest.useRealTimers();
});

test('ended: an error; the provider says expired with its date: kept; no notice: nothing asked', async () => {
  jest.useFakeTimers();
  const ended = Date.now() - DAY;
  const provider = { id: 'p', name: 'Prov', expiresAt: ended };
  const providers = { getActive: async () => provider, update: jest.fn() };
  const notices = fakeNotices();
  const authenticate = jest.fn(async () => {
    throw new AppError(ErrorCode.ACCOUNT_EXPIRED, 'expired', { details: { expiresAt: ended } });
  });
  const watch = createSubscriptionWatch({ notices, providers, makeClient: () => ({ authenticate }) });
  watch.show(provider, { first: true });
  expect([...notices.shown.values()][0].type).toBe('error');
  await watch.ask();
  expect(providers.update).not.toHaveBeenCalled();
  expect(notices.shown.size).toBe(1);
  const quiet = createSubscriptionWatch({ notices: fakeNotices(), providers, makeClient: () => ({ authenticate }) });
  await quiet.ask();
  expect(authenticate).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
});
