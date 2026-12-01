import { log } from '../core/logger.js';

/**
 * The lock screen of a trial build (licenseLock.js) over the app: shown when the trial has ended (the player closed first: nothing plays
 * behind it), gone once the device is activated. The countdown is worked out again every minute while the app is open; a device never
 * checked yet (no network at the start) asks the licence service again.
 */
export function startTrialLock({ lock, licensing, router, host = document.body, everyMs = 60000 }) {
  host.appendChild(lock.el);
  licensing.onChange((status) => {
    if (status.state !== 'expired') {
      lock.hide();
      return;
    }
    if (router.current && router.current.name === 'player') router.back();
    lock.show(status).catch(() => undefined);
  });
  licensing.check().catch((err) => log.warn('Licence check failed', err && err.message));
  return setInterval(() => {
    const status = licensing.status();
    (status && status.state === 'pending' ? licensing.check() : licensing.refresh()).catch(() => undefined);
  }, everyMs);
}
