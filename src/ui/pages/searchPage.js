import { h } from '../dom.js';
import { createHint } from '../atoms/hint.js';
import { createSkeletonLine } from '../atoms/skeleton.js';
import { createListRow } from '../atoms/listRow.js';
import { createHeading } from '../atoms/heading.js';
import { createButton } from '../atoms/button.js';
import { createChip } from '../atoms/chip.js';
import { createCarousel, VISIBLE_CARDS, AHEAD_CARDS } from '../components/carousel.js';
import { t, i18n } from '../../i18n/index.js';
import { createTypedRows, SEARCH_ORDER } from '../components/typedRows.js';
import { departmentLabel, personTitles } from './personPage.js';
import { peopleMatching, titlesByName } from '../../services/peopleIndex.js';
import { makeSearchKey } from '../../services/titleNormalizer.js';
import { SEARCH_BAR_ZONE } from '../components/topbar.js';
import { createSkeletonCard } from '../components/card.js';
import { collectionEntry } from '../../services/collections.js';
import { getEntry, isHidden, hasHidden } from '../../services/catalogQuery.js';
import { parseSearchPrefix, matchGenres, uniteGenres, matchRatings, uniteRatings, createEntryReader } from '../../services/genreSearch.js';
import { ageLabel } from '../ageLabel.js';
import { log } from '../../core/logger.js';
import { formatClockTime } from '../../core/clock.js';
import { FocusZone } from '../focus/FocusManager.js';
import { GridModel } from '../focus/models.js';
import { ensureVisible } from '../scroll.js';
import { clearNode } from '../lazyImage.js';

const PER_TYPE = 100; // results per type (the rows load their cards lazily)
const RECENT_ZONE = 'searchRecent';
const GENRES_ZONE = 'searchGenres';
const RATINGS_ZONE = 'searchRatings';
const TITLE_TYPES = ['movie', 'series'];

/**
 * Search page: the genres and the age ratings of the catalog and the last searches while nothing is typed, placeholders while a search runs, then the results as one carousel per type. The text field lives in the top bar:
 * it calls setQuery() while typing and focusResults() on Enter / Down. "Genre:Horror" (genreSearch.js) shows every film and series of a genre, "Rating:14+" those of an age rating.
 */
export function createSearchPage(ctx, params = {}) {
  const status = createHint({ className: 'search-status' });
  const rows = createTypedRows(ctx, { prefix: 'search', limit: PER_TYPE, linkFromField: true, upZone: SEARCH_BAR_ZONE, order: SEARCH_ORDER, onOpen: (entry) => remember() || open(entry) });

  /** A collection opens its page; a programme opens its channel / group with the focus on it; the rest opens its detail page. */
  function open(entry) {
    if (entry.collectionId) return ctx.router.push('collection', { id: entry.collectionId, section: 'search' });
    if (entry.person) return ctx.router.push('person', { kind: entry.person.kind, id: entry.person.id, name: entry.person.name, section: 'search' });
    if (entry.isProgramme) return ctx.openEntry(entry.row, { section: 'search', programme: entry.start });
    return ctx.openEntry(entry, { section: 'search' });
  }

  /** Programmes of the guide whose title matches, as cards: the picture of their channel / group, "21:00 – 22:30" under the title. */
  async function matchingProgrammes(text) {
    if (!ctx.epg || !ctx.epg.searchProgrammes) return [];
    const current = await ctx.active.get();
    if (!current) return [];
    const [found, prefs] = await Promise.all([ctx.epg.searchProgrammes(text, { limit: PER_TYPE }), ctx.settings.get()]);
    const format = (ms) => formatClockTime(new Date(ms), prefs.timeFormat || 'auto', i18n.getLocale());
    const out = [];
    for (const p of found) {
      const row = await getEntry(current.db, p.rowKey).catch(() => null);
      if (!row) continue;
      out.push({
        key: `programme:${p.channelId}:${p.start}`,
        type: 'programme',
        isProgramme: true,
        name: p.title,
        icon: row.icon,
        adult: row.adult,
        subtitle: `${format(p.start)} – ${format(p.stop)}`,
        start: p.start,
        row,
      });
    }
    return out;
  }
  // TMDB's people / companies checked against the catalog (their credits, kept a day by the TMDB service): only the first ones of each
  // kind, a few at a time, within a time limit (the search does not wait longer for them).
  const CHECK_PEOPLE = 12;
  const CHECK_COMPANIES = 8;
  const CHECK_AT_ONCE = 3;
  const CHECK_MS = 4000;

  /** The items of `list` for which `test(item)` resolves true, in order; `limit` at a time; those not answered by `ms` are left out. */
  async function keepMatching(list, test, ms) {
    const keep = new Array(list.length).fill(false);
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const i = next;
        next += 1;
        keep[i] = await test(list[i]).catch(() => false);
      }
    };
    const all = Promise.all(Array.from({ length: Math.min(CHECK_AT_ONCE, list.length) }, worker));
    await Promise.race([all, new Promise((resolve) => setTimeout(resolve, ms))]);
    return list.filter((_, i) => keep[i]);
  }

  /**
   * People and production companies whose name matches, only those with films or series in the catalog (their page is never empty):
   * TMDB's (with their photo / logo; the catalog's titles among their credits, and for a person the titles whose provider details name
   * them) when TMDB is on, and the people the provider's details name (cast, directors: always in the catalog) that TMDB did not give; a
   * card opens the person page.
   */
  async function matchingPeople(text) {
    const out = [];
    const seen = new Set();
    const current = await ctx.active.get();
    if (!current) return out;
    const getEntryOf = (key) => getEntry(current.db, key).catch(() => null);
    const byName = (role, name) => titlesByName(current.db, role, name).catch(() => []);
    const tmdb = ctx.tmdb && ctx.tmdb.enabled && ctx.tmdb.searchPeople ? ctx.tmdb : null;
    if (tmdb) {
      const [people, companies] = await Promise.all([tmdb.searchPeople('person', text).catch(() => []), tmdb.searchPeople('company', text).catch(() => [])]);
      const inCatalog = async (p) => {
        const info = await (p.kind === 'company' ? tmdb.company(p.id) : tmdb.person(p.id));
        return (await personTitles({ info, name: p.name, kind: p.kind, getEntryOf, byName })).length > 0;
      };
      const found = await keepMatching(people.slice(0, CHECK_PEOPLE).concat(companies.slice(0, CHECK_COMPANIES)), inCatalog, CHECK_MS);
      found.forEach((p) => {
        if (p.kind === 'person') seen.add(makeSearchKey(p.name));
        out.push({ key: `${p.kind}:t${p.id}`, type: p.kind, name: p.name, icon: p.photo, subtitle: p.kind === 'company' ? p.department : departmentLabel(p.department), person: { kind: p.kind, id: p.id, name: p.name } });
      });
    }
    const names = await peopleMatching(current.db, text).catch(() => []);
    names.forEach((p) => {
      if (seen.has(makeSearchKey(p.name))) return;
      const roles = p.roles.map((role) => t(role === 'director' ? 'person.director' : 'person.cast')).join(', ');
      out.push({ key: `person:n${makeSearchKey(p.name)}`, type: 'person', name: p.name, icon: '', subtitle: roles, person: { kind: 'person', id: null, name: p.name } });
    });
    return out;
  }
  const skeleton = h('div', { class: 'search-skeleton' }, createSkeletonLine({ className: 'title' }), h('div', { class: 'skeleton-row' }, [0, 1, 2, 3, 4, 5].map(() => createSkeletonCard())));
  skeleton.style.display = 'none';
  // The start of the page (nothing typed): the genres and the age ratings as rows of chips, then the last searches, each with its bin.
  const genresEl = h('div', { class: 'search-chips search-genres' });
  const ratingsEl = h('div', { class: 'search-chips search-ratings' });
  const recentList = h('div', { class: 'list search-recent-list' });
  const recentEl = h('div', { class: 'search-recent' }, createHeading({ text: t('search.recent'), className: 'carousel-title' }), recentList);
  const startEl = h('div', { class: 'search-start' }, genresEl, ratingsEl, recentEl);
  startEl.style.display = 'none';
  let recentNodes = []; // for each search: its row, its bin
  let recent = [];
  let recentRegistered = false;
  let chipRows = []; // the carousels of chips on screen (genres, ratings)
  let query = '';
  let token = 0;
  let destroyed = false;

  /** The text of the search whose result was opened counts as a real search: it goes in the recent ones. */
  function remember() {
    if (ctx.searchHistory && query.length >= 2) ctx.searchHistory.add(query).catch(() => undefined);
    return false;
  }

  /** Runs a search picked on the page (a recent one, a genre, a rating): its text goes in the field of the top bar. */
  function pick(text) {
    if (ctx.setSearchText) ctx.setSearchText(text);
    if (ctx.searchHistory) ctx.searchHistory.add(text).catch(() => undefined);
    page.setQuery(text).then(() => rows.focusFirst());
  }

  const recentZone = new FocusZone({
    id: RECENT_ZONE,
    nodes: () => recentNodes,
    model: new GridModel({ columns: 2, getCount: () => recentNodes.length }),
    onFocus: (i) => {
      if (!recentNodes[i]) return;
      recentNodes[i].classList.add('focused');
      ensureVisible(recentNodes[i], { first: i < 2 });
    },
    onBlur: (i) => recentNodes[i] && recentNodes[i].classList.remove('focused'),
    onActivate: (i) => {
      const text = recent[Math.floor(i / 2)];
      if (!text) return;
      if (i % 2 === 0) pick(text);
      else removeRecent(text, i).catch((err) => log.warn('Search not removed', err && err.message));
    },
  });

  /** The bin of a recent search: the focus stays on the bin that takes its place (the last one, then the chips above or the field). */
  async function removeRecent(text, index) {
    await ctx.searchHistory.remove(text);
    if (destroyed || !recentRegistered) return;
    renderRecent(await ctx.searchHistory.list().catch(() => []));
    if (recent.length) ctx.focus.focus(RECENT_ZONE, Math.min(index, recentNodes.length - 1));
    else ctx.focus.focus(chipRows.length ? chipRows[chipRows.length - 1].zone.id : SEARCH_BAR_ZONE);
  }

  function renderRecent(list) {
    recent = list;
    clearNode(recentList);
    recentNodes = [];
    recent.forEach((text) => {
      const row = createListRow({ label: text }).el;
      const bin = createButton({ label: t('search.recentRemove'), icon: 'remove', variant: 'danger', iconOnly: true, className: 'panel-button' });
      recentNodes.push(row, bin);
      recentList.appendChild(h('div', { class: 'search-recent-item' }, row, bin));
    });
    recentEl.style.display = recent.length ? '' : 'none';
    if (recent.length && !recentRegistered) {
      ctx.focus.register(recentZone);
      recentRegistered = true;
    } else if (!recent.length && recentRegistered) {
      ctx.focus.unregister(RECENT_ZONE);
      recentRegistered = false;
    }
  }

  function clearChips() {
    chipRows.forEach((row) => ctx.focus.unregister(row.zone.id));
    chipRows = [];
    clearNode(genresEl);
    clearNode(ratingsEl);
  }

  /** A row of chips ([{ name }]) under its title: OK on one runs the search "prefix:name". */
  function addChips(el, { id, title, prefix, items }) {
    if (!items.length) return;
    const row = createCarousel({
      id,
      title,
      items,
      visible: items.length, // chips are small: all of them at once
      make: (item) => ({ el: createChip({ text: item.name, link: true }) }),
      onOpen: (item) => pick(`${prefix}:${item.name}`),
      revealTop: !chipRows.length,
      className: 'chips',
    });
    el.appendChild(row.el);
    ctx.focus.register(row.zone);
    chipRows.push(row);
  }

  /** The genres of the films and series of the catalog, once each. */
  async function allGenres() {
    if (!ctx.genres) return [];
    const lists = await Promise.all(TITLE_TYPES.map((type) => ctx.genres.list(type).catch(() => [])));
    if (!hasHidden()) return uniteGenres(...lists);
    // A kids profile: a genre whose titles are all hidden is not named.
    const counts = await Promise.all(TITLE_TYPES.map((type) => ctx.genres.counts(type).catch(() => new Map())));
    return uniteGenres(...lists.map((list, i) => list.filter((g) => counts[i].get(g.key))));
  }

  /** The age ratings of the films and series of the catalog (only what this profile may see), once each. */
  async function allRatings() {
    if (!ctx.ratings) return [];
    return uniteRatings(...(await Promise.all(TITLE_TYPES.map((type) => ctx.ratings.list(type).catch(() => [])))));
  }

  function hideStart() {
    startEl.style.display = 'none';
    clearChips();
    if (recentRegistered) {
      ctx.focus.unregister(RECENT_ZONE);
      recentRegistered = false;
    }
  }

  /** The start of the page: the genres, the ratings and the last searches to pick from (nothing when there are none). */
  async function showStart() {
    const mine = (token += 1);
    rows.set([]);
    skeleton.style.display = 'none';
    status.textContent = '';
    const [list, genres, ages] = await Promise.all([ctx.searchHistory ? ctx.searchHistory.list().catch(() => []) : [], allGenres(), allRatings()]);
    if (destroyed || mine !== token) return;
    clearChips();
    addChips(genresEl, { id: GENRES_ZONE, title: t('detail.genres'), prefix: t('favorites.genre'), items: genres });
    addChips(ratingsEl, { id: RATINGS_ZONE, title: t('detail.certification'), prefix: t('detail.certification'), items: ages.map((age) => ({ name: ageLabel(age) })) });
    renderRecent(list);
    startEl.style.display = chipRows.length || recent.length ? '' : 'none';
    const zones = chipRows.map((row) => row.zone.id).concat(recent.length ? [RECENT_ZONE] : []);
    if (!zones.length) return;
    if (ctx.linkSearchDown) ctx.linkSearchDown(zones[0]);
    // Up from the first zone: the field again, without opening the keyboard (OK on it opens it).
    ctx.focus.link(zones[0], 'up', SEARCH_BAR_ZONE);
    for (let i = 1; i < zones.length; i += 1) {
      ctx.focus.link(zones[i - 1], 'down', zones[i]);
      ctx.focus.link(zones[i], 'up', zones[i - 1]);
    }
  }

  /** What a "Prefix:value" search looks in: `find(text)` the genres / ratings the text names, `keys(type, found)` the titles of one. */
  const SPECIAL = {
    genre: { find: async (text) => matchGenres(await allGenres(), text), keys: (type, genre) => ctx.genres.entryKeys(type, genre.key) },
    rating: { find: async (text) => matchRatings(await allRatings(), text, ageLabel), keys: (type, age) => ctx.ratings.entryKeys(type, age) },
  };

  /** Every film and series of the genres (or ratings) a text names, newest first: a row each, read while scrolling. */
  async function specialResults({ kind, text }) {
    const matched = await SPECIAL[kind].find(text);
    const current = matched.length ? await ctx.active.get() : null;
    if (!current) return { found: [], more: null };
    const more = {};
    const lists = await Promise.all(
      TITLE_TYPES.map(async (type) => {
        const keys = await Promise.all(matched.map((one) => SPECIAL[kind].keys(type, one)));
        const reader = createEntryReader(Array.from(new Set([].concat(...keys))), (key) => getEntry(current.db, key));
        more[type] = (count) => reader.next(count);
        return reader.next(VISIBLE_CARDS + AHEAD_CARDS);
      }),
    );
    return { found: [].concat(...lists), more };
  }

  /** Collections whose name matches, as card entries (shown first, in their own carousel). */
  async function matchingCollections(text) {
    const current = await ctx.active.get();
    if (!current) return [];
    const list = await ctx.collections.search(current.provider.id, text);
    return Promise.all(list.slice(0, PER_TYPE).map((c) => collectionEntry(current.db, c, getEntry, (count) => t('collections.items', { count }))));
  }

  let running = false; // a search is under way: its placeholders stay until it answers

  async function run() {
    const special = parseSearchPrefix(query);
    if (query.length < 2 || (special && !special.text)) {
      await showStart();
      return;
    }
    hideStart();
    const mine = (token += 1);
    skeleton.style.display = '';
    running = true;
    try {
      if (special) {
        const { found, more } = await specialResults(special);
        if (destroyed || mine !== token) return;
        rows.set(found, { more });
        skeleton.style.display = 'none';
        status.textContent = found.length ? '' : t('common.empty');
        return;
      }
      // A kids profile: adult titles are never among the results.
      // The titles, the collections, the guide's programmes and the people are asked together.
      const [titles, collections, programmes, people] = await Promise.all([
        ctx.search.search(query, { limit: PER_TYPE * 3, perType: true }) /* more than shown: some may be hidden */,
        ctx.collections ? matchingCollections(query) : [],
        matchingProgrammes(query).catch(() => []),
        matchingPeople(query).catch(() => []),
      ]);
      const found = titles.filter((row) => !isHidden(row.key)).concat(collections, programmes, people);
      if (destroyed || mine !== token) return;
      rows.set(found);
      skeleton.style.display = 'none';
      status.textContent = query.length >= 2 && !found.length ? t('common.empty') : '';
    } catch (err) {
      skeleton.style.display = 'none';
      log.warn('Search failed', err && err.message);
    } finally {
      if (mine === token) running = false;
    }
  }

  const page = {
    el: h('section', { class: 'page search' }, startEl, status, skeleton, rows.el),
    mount() {
      query = String(params.query || '').trim();
      run();
    },
    destroy() {
      destroyed = true;
      hideStart();
      rows.destroy();
    },
    /**
     * Called at every keystroke (before the debounce): the placeholders replace the start of the page until the results arrive. The TV
     * keyboard also sends an input event when it closes (Down / Done) without changing the text: then the results stay as they are.
     */
    showSkeleton(text) {
      if (text !== undefined && String(text).trim() === query && query.length >= 2) return;
      hideStart();
      status.textContent = '';
      skeleton.style.display = '';
    },
    /** The field was emptied: the genres, the ratings and the recent searches are back. */
    showRecent() {
      query = '';
      return showStart();
    },
    /** Called by the top bar while typing. */
    setQuery(text) {
      const next = String(text || '').trim();
      if (next === query) {
        // Same text (e.g. Enter / Down after typing): keep the cards and the focus, and never leave placeholders on screen.
        if (!running) skeleton.style.display = 'none';
        return Promise.resolve();
      }
      query = next;
      return run();
    },
    getQuery: () => query,
    /** Moves the focus from the search field to the first result. */
    focusResults: () => rows.focusFirst() || (chipRows.length ? ctx.focus.focus(chipRows[0].zone.id) : recentRegistered ? ctx.focus.focus(RECENT_ZONE, 0) : false),
    saveState: () => ({ query, focus: rows.savedFocus() }),
    restoreState(state) {
      if (state && state.query) {
        query = state.query;
        run().then(() => rows.focusSaved(state.focus)); // back on the result that was opened
      }
    },
  };
  return page;
}
