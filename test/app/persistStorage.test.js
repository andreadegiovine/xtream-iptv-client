import { requestPersistentStorage } from '../../src/app/persistStorage.js';
import { isQuotaError, toAppError, ErrorCode } from '../../src/core/errors.js';

test('persistent storage: asked once, kept when already granted, null without the API or on failure', async () => {
  const persist = jest.fn(async () => true);
  expect(await requestPersistentStorage({ persisted: async () => false, persist })).toBe(true);
  expect(persist).toHaveBeenCalledTimes(1);
  const again = jest.fn(async () => true);
  expect(await requestPersistentStorage({ persisted: async () => true, persist: again })).toBe(true);
  expect(again).not.toHaveBeenCalled();
  expect(await requestPersistentStorage({ persist: async () => false })).toBe(false);
  expect(await requestPersistentStorage(null)).toBeNull();
  expect(await requestPersistentStorage({ persist: async () => { throw new Error('x'); } })).toBeNull();
});

test('a full storage is its own error (its message says what to do)', () => {
  const quota = Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
  expect(isQuotaError(quota)).toBe(true);
  expect(isQuotaError({ name: 'AbortError', cause: quota })).toBe(true);
  expect(isQuotaError(new Error('network'))).toBe(false);
  expect(toAppError(quota).code).toBe(ErrorCode.STORAGE_FULL);
  expect(toAppError(new Error('x')).code).toBe(ErrorCode.UNKNOWN);
});
