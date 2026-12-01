import { subscriptionStatus } from '../services/subscription.js';
import { createProviderClient } from '../services/providerTypes.js';
import { ErrorCode } from '../core/errors.js';
import { formatDate } from '../core/format.js';
import { t, i18n } from '../i18n/index.js';
import { log } from '../core/logger.js';

/**
 * The notice of the provider's subscription: a warning when it ends in less than 10 days, an error when it has ended. `ask()` reads the
 * end from the provider again (one login) while the notice is due, `refresh()` from what is saved (a catalog sync writes it): renewed,
 * the notice goes.
 */
export function createSubscriptionWatch({ notices, providers, makeClient = createProviderClient, everyMs = 30 * 60 * 1000 }) {
  let noticeId = null;
  let timer = null;
  let asking = false;

  let shownType = '';
  /** `first`: the start (shown); later the notice changes in place, goes when renewed, and is not shown again once the user closed it. */
  function show(provider, { first = false } = {}) {
    const status = provider ? subscriptionStatus(provider) : null;
    if (!status) {
      if (noticeId !== null) notices.close(noticeId);
      noticeId = null;
      clearInterval(timer);
      timer = null;
      return;
    }
    const date = formatDate(status.until, i18n.getLocale());
    let key = 'notice.subscriptionLeft';
    if (status.expired) key = 'notice.subscriptionExpired';
    else if (status.days === 0) key = 'notice.subscriptionToday';
    else if (status.days === 1) key = 'notice.subscriptionOne';
    const message = t(key, { days: status.days, date });
    if (!first && noticeId !== null && status.type === shownType && notices.update(noticeId, message)) return; // still shown: its text
    if (!first && (noticeId === null || status.type === shownType)) return; // closed by the user meanwhile: not again
    noticeId = notices.show({ type: status.type, title: provider.name, message, permanent: true, key: 'subscription' });
    shownType = status.type;
    if (!timer) timer = setInterval(() => ask(), everyMs);
  }

  const refresh = () =>
    providers
      .getActive()
      .then(show)
      .catch(() => undefined);

  async function ask() {
    if (asking || noticeId === null) return;
    asking = true;
    try {
      const provider = await providers.getActive();
      if (!provider || provider.type === 'm3u') return;
      let expiresAt = null;
      try {
        const auth = await makeClient(provider).authenticate();
        expiresAt = (auth && auth.user && auth.user.expiresAt) || null;
      } catch (err) {
        if (!(err && err.code === ErrorCode.ACCOUNT_EXPIRED && err.details && err.details.expiresAt)) throw err; // offline: as it is
        expiresAt = err.details.expiresAt;
      }
      if (expiresAt !== (provider.expiresAt || null)) {
        log.info(`Subscription: the provider's end is now ${expiresAt ? new Date(expiresAt).toISOString().slice(0, 10) : 'none'}`);
        await providers.update(provider.id, { expiresAt });
      }
      await refresh();
    } catch (err) {
      log.warn('Subscription check failed', err && err.message);
    } finally {
      asking = false;
    }
  }

  return { show, refresh, ask };
}
