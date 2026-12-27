import { t, i18n } from '../i18n/index.js';
import { formatNumber } from '../core/format.js';
import { continueRecords } from '../services/userLists.js';
import { visibleFavorites } from '../services/favoriteEntries.js';

/**
 * The bins of the lists the user fills (the head of their grids, Settings › Catalog). Each asks first, then empties the list and resolves
 * true; false when cancelled or when there was nothing to remove. `type`: only the films, the series or the channels.
 */

const TYPES = ['movie', 'series', 'live'];

/** Asks before removing `count` things; with nothing to remove it only says so. */
async function ask(ctx, { title, count, text, notes = [], confirmLabel = t('settings.confirmRemove') }) {
  if (!count) {
    ctx.notices.info(t('common.empty'), { key: 'clear' });
    return false;
  }
  const message = [t(text, { count: formatNumber(count, i18n.getLocale()) })].concat(notes.filter(Boolean)).join(' ');
  return Boolean(await ctx.dialogs.confirm({ title, message, confirmLabel, cancelLabel: t('setup.cancel') }));
}

/** The sidebars of the grids no longer show the entry, from their first drawing. */
function forgetCounts(ctx, current, kind, type) {
  if (ctx.navCounts) (type ? [type] : TYPES).forEach((one) => ctx.navCounts.set(current.provider.id, `${one}:${kind}`, 0));
}

/** "Continue watching": every title back to the start (as "Rewind" on its page: of a series the episodes seen are forgotten too). */
export async function clearContinue(ctx, { type = null } = {}) {
  const current = await ctx.active.get();
  const records = current ? await continueRecords(ctx, current, type) : [];
  const onTrakt = Boolean(ctx.trakt && ctx.trakt.enabled && (await ctx.trakt.isConnected().catch(() => false)));
  const ok = await ask(ctx, {
    title: t('clear.continue'),
    count: records.length,
    text: 'clear.continueConfirm',
    notes: [records.some((r) => r.type === 'series') && t('clear.seriesNote'), onTrakt && t('clear.traktNote')],
    confirmLabel: t('detail.rewind'),
  });
  if (!ok) return false;
  await ctx.watch.rewindAll(current.provider.id, records);
  forgetCounts(ctx, current, 'continue', type);
  ctx.notices.success(t('notice.done'), { key: 'clear' });
  return true;
}

/** Favourites: `entries` (the ones of the grid on screen), or all the ones the catalog shows. */
export async function clearFavorites(ctx, { type = null, entries = null } = {}) {
  const current = await ctx.active.get();
  const shown = entries || (current ? await visibleFavorites(ctx, current) : []);
  if (!(await ask(ctx, { title: t('clear.favorites'), count: shown.length, text: 'clear.favoritesConfirm' }))) return false;
  await ctx.favorites.removeKeys(current.provider.id, shown.map((entry) => entry.key));
  if (type !== 'collection') forgetCounts(ctx, current, 'favorites', type);
  if (ctx.refreshTopbar) ctx.refreshTopbar().catch(() => undefined); // its Favorites entry goes with the last one
  ctx.notices.success(t('notice.removed'), { key: 'clear' });
  return true;
}

/** Recent searches. */
export async function clearSearches(ctx) {
  const list = await ctx.searchHistory.list();
  if (!(await ask(ctx, { title: t('clear.searches'), count: list.length, text: 'clear.searchesConfirm' }))) return false;
  await ctx.searchHistory.clear();
  ctx.notices.success(t('notice.removed'), { key: 'clear' });
  return true;
}
