import { h } from '../dom.js';
import { createIconButton } from '../atoms/iconButton.js';
import { createChip, createChipLabel } from '../atoms/chip.js';
import { createHint } from '../atoms/hint.js';
import { createHeading } from '../atoms/heading.js';
import { createPlaceholder } from '../atoms/placeholder.js';
import { createMetaSeparator, createMetaRating, createMetaText, createMetaTmdb } from '../atoms/metaParts.js';
import { streamLabel, sourceNames } from '../streamLabel.js';
import { decodeId, decodeCategory } from '../../services/catalogUnion.js';
import { cssUrl } from '../cssUrl.js';
import { isEmptySeries, markUnavailable } from '../../services/unavailable.js';
import { scheduleId, LEAD_MS } from '../../services/scheduledViewing.js';
import { formatClockTime } from '../../core/clock.js';
import { formatDate } from '../../core/format.js';
import { t, i18n } from '../../i18n/index.js';
import { icon } from '../icons.js';
import { createButton } from '../atoms/button.js';
import { skeletonCarousel } from '../components/skeletons.js';
import { FocusZone } from '../focus/FocusManager.js';
import { ListModel } from '../focus/models.js';
import { ensureVisible } from '../scroll.js';
import { focusRowAt, savedRowFocus } from '../rowFocus.js';
import { createCarousel } from '../components/carousel.js';
import { createSelectField } from '../atoms/selectField.js';
import { getEntry, listCategories, listNetworks, createMergeSearch } from '../../services/catalogQuery.js';
import { ratingAge } from '../../services/kidsLimits.js';
import { ageLabel } from '../ageLabel.js';
import { peopleFromInfo, writePeople } from '../../services/peopleIndex.js';
import { rebuildLive } from '../../services/rebuildLive.js';
import { watchKey, shouldResume, isWatched } from '../../services/watchStore.js';
import { formatClock } from '../../services/playerController.js';
import { youtubeId } from '../../services/trailer.js';
import { mergeGenres } from '../../services/genres.js';
import { addToCollection } from '../components/collectionFlows.js';
import { log } from '../../core/logger.js';

import { flattenEpisodes, pickNextEpisode, formatRuntime, seasonsLabel, episodesLabel, detailMetaParts, castFrom, tagsFrom, seasonOptionLabel, seasonIndexOf, landingIndex } from './detail/model.js';
import { TOPBAR_ZONE } from '../components/topbar.js';

export { flattenEpisodes, pickNextEpisode, formatRuntime, seasonsLabel, episodesLabel, detailMetaParts, castFrom, tagsFrom, seasonOptionLabel, seasonIndexOf, landingIndex };

export function createDetailPage(ctx, params) {
  let entry = null;
  let providerId = null;
  let info = null; // provider details (plot, cast, seasons...)
  let detailsLoading = false; // the provider's details are being asked (a series: its episodes' skeleton)
  let metaLoading = false; // TMDB's metadata is being asked (the cast's skeleton)
  let relatedLoading = false; // the suggestions are being asked (their skeleton)
  let meta = null; // TMDB (localized text, rating, credits)
  let categoryItems = []; // [{ id, name }]
  let collectionItems = []; // collections that hold this title: [{ id, name }]
  let categoryNames = new Map();
  let names = new Map(); // slot → name of the active providers (catalogUnion.js)
  let db = null;
  let mergeAvailable = false; // grouping is on: a single channel can be merged by hand
  let networkChoices = []; // Live TV networks a channel can be added to: [{ key, name, networkId }]
  let manualIds = new Set(); // streams added to a group by hand
  let related = []; // catalog entries "you might also like"
  let favorite = false;
  let selectedMember = null;
  let seasonIndex = 0;
  let seasonChosen = false;
  let records = [];
  let rows = []; // vertical chain of focus zones: { id, zone }
  let destroyed = false;
  let focusedOnce = false;
  let autoFocus = null; // { id, index } of a row the page focused by itself before the play button existed
  // Opened from the guide on a programme: once the list is there, the focus starts on it (its start time, or null).
  let landOn = typeof params.programme === 'number' ? params.programme : null;
  let restoredFocus = null; // { id, index } saved when the page was left (see saveState)
  let pageChoice = null; // where the page put the focus by itself (the first build): a restored focus still replaces it
  let epgDay = null; // the past day whose programmes the schedule shows ('2026-11-10'), or null: the days, the one on and the next
  const dayKey = (ms) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  let backdropUrl = '';
  let posterUrl = '';
  const poster = h('div', { class: 'detail-poster loading' });
  const backdropEl = h('div', { class: 'detail-backdrop' });
  const titleEl = createHeading({ level: 1, className: 'detail-title' });
  const metaEl = h('p', { class: 'detail-meta' });
  const versionEl = h('div', { class: 'detail-version' });
  const plotEl = h('p', { class: 'detail-plot' });
  const actionsEl = h('div', { class: 'detail-actions' });
  const collectionsEl = h('div', { class: 'detail-categories' });
  const categoriesEl = h('div', { class: 'detail-categories' });
  const tagsEl = h('div', { class: 'detail-categories' });
  const directorEl = h('div', { class: 'detail-categories' });
  const ratingEl = h('div', { class: 'detail-categories' });
  const companiesEl = h('div', { class: 'detail-categories' });
  const episodesEl = h('div', { class: 'detail-section' });
  const castEl = h('div', { class: 'detail-section' });
  const relatedEl = h('div', { class: 'detail-section' });
  const epgEl = h('div', { class: 'detail-epg' });
  const el = h(
    'section',
    { class: 'page detail loading' },
    backdropEl,
    poster,
    h('div', { class: 'detail-body' }, titleEl, metaEl, versionEl, actionsEl, plotEl, collectionsEl, categoriesEl, tagsEl, ratingEl, directorEl, companiesEl, epgEl, episodesEl, castEl, relatedEl),
  );

  const data = () => ({
    title: (meta && meta.title) || (entry && entry.name) || '',
    year: (meta && meta.year) || (entry && entry.year) || (info && info.year) || null,
    rating: (meta && meta.rating) || (entry && entry.rating) || null,
    runtime: (meta && meta.runtime) || (info && info.duration ? Math.round(info.duration / 60) : null),
    seasons: (info && info.seasons && info.seasons.length) || (meta && meta.seasons) || null,
    episodes: (info && info.episodeCount) || (meta && meta.episodes) || null,
  });

  function play({ list, startIndex, restart = false, ext, id }) {
    const playlist = list || [{ id: id || (selectedMember ? selectedMember.id : entry.defaultId), ext: ext !== undefined ? ext : selectedMember ? selectedMember.ext : '', title: '' }];
    ctx.router.push('player', {
      type: entry.type,
      entryKey: entry.key,
      title: data().title,
      // The TMDB id the page found (its key, the details, or TMDB's search by title): OpenSubtitles searches by it.
      tmdbId: (meta && meta.tmdbId) || entry.tmdbId || null,
      icon: entry.icon,
      playlist,
      index: startIndex || 0,
      restart,
      live: params.live || null,
      epgChannelId: entry.epgChannelId,
      section: params.section,
    });
  }

  /** The trailer plays in the app's own player (same controls as a film, without aspect ratio and subtitles). */
  const trailers = ctx.trailers || { inApp: true, available: true, open: () => false };

  function playTrailer(videoId) {
    // Platforms without an in-app trailer player open it outside (webOS: the YouTube app).
    if (!trailers.inApp) {
      trailers.open(videoId);
      return;
    }
    ctx.router.push('player', { type: 'trailer', trailer: { videoId }, entryKey: entry.key, title: data().title, playlist: [{ id: '', ext: '', title: t('detail.trailer') }], index: 0, section: params.section });
  }

  async function chooseStream() {
    const value = await ctx.dialogs.choose({
      title: t('detail.version'),
      options: entry.members.map((m) => ({ label: streamLabel(m, names), value: m.id })),
      selected: selectedMember.id,
    });
    if (value === null || destroyed) return;
    selectedMember = entry.members.find((m) => m.id === value);
    updateCategoryItems();
    fillText(); // the picture follows the version
    build();
  }

  /** The categories shown are the ones of the version that is selected (a grouped channel changes them with the version). */
  function updateCategoryItems() {
    const ids = entry.isGroup && selectedMember ? [selectedMember.categoryId] : entry.categoryIds || [];
    categoryItems = ids.filter((id) => categoryNames.has(id)).map((id) => ({ id, name: categoryNames.get(id) }));
  }

  /** The collections that hold this title, as chips before the categories. */
  async function loadCollections() {
    if (!ctx.collections || !entry) return;
    collectionItems = (await ctx.collections.list(providerId)).filter((c) => c.entryKeys.includes(entry.key)).map((c) => ({ id: c.id, name: c.name }));
    if (!destroyed) build();
  }

  /** Merges this channel with another one (or with a group) chosen in a search box; the link is kept across syncs. */
  async function mergeChannel() {
    const picked = await ctx.dialogs.search({ title: t('merge.title'), placeholder: t('search.placeholder'), emptyLabel: t('common.empty'), minLength: 0, autoFocus: false, run: createMergeSearch(db, entry.defaultId, ctx.search && ctx.search.mergeCandidates ? (query, limit) => ctx.search.mergeCandidates(query, { limit, skipId: entry.defaultId }) : null) });
    if (!picked || destroyed) return;
    try {
      await ctx.liveGrouping.link(providerId, entry.defaultId, picked.memberId, picked.group);
      await rebuildLive(ctx);
      manualIds = await ctx.liveGrouping.manual(providerId);
      entry = (await getEntry(db, entry.key)) || entry;
      if (!destroyed) build();
      ctx.notices.success(t('notice.done'), { key: 'merge' });
    } catch (err) {
      log.warn('Merge failed', err && err.message);
      ctx.notices.error(t('error.UNKNOWN'), { key: 'merge' });
    }
  }

  /** Adds this channel (or every version of this group) to a network chosen in the search box; the link is kept across syncs. */
  async function addToNetwork() {
    const fold = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const picked = await ctx.dialogs.search({
      title: t('networks.add'),
      placeholder: t('search.placeholder'),
      emptyLabel: t('common.empty'),
      minLength: 0,
      autoFocus: false,
      run: async (text) => networkChoices.filter((n) => !text || fold(n.name).includes(fold(text))).map((n) => ({ key: n.key, name: n.name, networkId: n.networkId })),
    });
    if (!picked || destroyed) return;
    try {
      await ctx.liveGrouping.linkNetwork(providerId, entry.isGroup ? entry.memberIds : [entry.defaultId], picked.networkId);
      await rebuildLive(ctx);
      entry = (await getEntry(db, entry.key)) || entry;
      if (!destroyed) build();
      ctx.notices.success(t('notice.added'), { key: 'network' });
    } catch (err) {
      log.warn('Add to network failed', err && err.message);
      ctx.notices.error(t('error.UNKNOWN'), { key: 'network' });
    }
  }

  /** A channel that is in a group: opens the group's page. */
  async function openGroup() {
    const group = await getEntry(db, entry.groupKey);
    if (group && !destroyed) ctx.openEntry(group, { section: params.section });
  }

  /** Takes the selected version out of the group, when it was added by hand. */
  async function ungroupChannel() {
    const gone = selectedMember;
    try {
      await ctx.liveGrouping.unlink(providerId, gone.id);
      await rebuildLive(ctx);
      manualIds = await ctx.liveGrouping.manual(providerId);
      ctx.notices.success(t('notice.removed'), { key: 'merge' });
      const next = await getEntry(db, entry.key);
      if (destroyed) return;
      if (!next) {
        ctx.router.back(); // the group had only two channels: it is gone
        return;
      }
      entry = next;
      selectedMember = entry.members.find((m) => m.id === entry.defaultId) || entry.members[0];
      updateCategoryItems();
      build();
    } catch (err) {
      log.warn('Ungroup failed', err && err.message);
      ctx.notices.error(t('error.UNKNOWN'), { key: 'merge' });
    }
  }

  async function chooseSeason() {
    const value = await ctx.dialogs.choose({
      title: t('detail.season'),
      options: info.seasons.map((s, i) => ({ label: seasonOptionLabel(s), value: i })),
      selected: seasonIndex,
    });
    if (value === null || destroyed) return;
    seasonIndex = value;
    seasonChosen = true;
    build();
  }

  /** Icon-only button row (play / resume) with its own horizontal zone. */
  function createActions(buttons, initial) {
    const nodes = buttons.map((b) => createIconButton({ icon: b.icon, label: b.label, active: b.active }));
    while (actionsEl.firstChild) actionsEl.removeChild(actionsEl.firstChild);
    nodes.forEach((n) => actionsEl.appendChild(n));
    if (buttons.note) actionsEl.appendChild(h('span', { class: 'detail-note', text: buttons.note }));
    const zone = new FocusZone({
      id: 'detailActions',
      nodes: () => nodes,
      model: new ListModel({ orientation: 'horizontal', getCount: () => nodes.length }),
      onFocus: (i) => {
        nodes[i].classList.add('focused');
        ensureVisible(actionsEl, { margin: 24 });
      },
      onBlur: (i) => nodes[i] && nodes[i].classList.remove('focused'),
      onActivate: (i) => buttons[i].run(),
    });
    zone.index = initial;
    return zone;
  }

  function setRows(next) {
    const landing = landOn !== null && next.find((r) => r.id === 'detailEpg');
    if (landing) landOn = null; // only the first time the programme list is there
    let keep = ctx.focus.activeId && rows.some((r) => r.id === ctx.focus.activeId) ? { id: ctx.focus.activeId, index: ctx.focus.active.index } : null;
    // Coming back to the page (a title, a person or a company opened from one of its rows, the player): the focus where it was, once its
    // row is there — also when the page has meanwhile put the focus on its own first choice (the cast and the people arrive later), but
    // not once the user moved it.
    const onPageChoice = keep && pageChoice && keep.id === pageChoice.id && keep.index === pageChoice.index;
    if ((!keep || onPageChoice) && restoredFocus && next.some((r) => r.id === restoredFocus.id)) {
      keep = restoredFocus;
      restoredFocus = null;
      focusedOnce = true;
      autoFocus = null;
    }
    // The details of a series arrive after the first build: the focus the page chose on its own moves to the play button once it exists.
    const hasActions = next.some((r) => r.id === 'detailActions');
    if (keep && autoFocus && hasActions && keep.id === autoFocus.id && keep.index === autoFocus.index) keep = null;
    rows.forEach((r) => ctx.focus.unregister(r.id));
    rows = next;
    if (rows.length) {
      // Reaching the first row scrolls the whole page back up (title and subtitle included).
      const first = rows[0].zone;
      const original = first.onFocus;
      first.onFocus = (i) => {
        original(i);
        el.scrollTop = 0;
      };
    }
    rows.forEach((r, i) => {
      ctx.focus.register(r.zone);
      // Up from the first row: the top bar (Down from the bar comes back, enterFromBar).
      ctx.focus.link(r.id, 'up', i > 0 ? rows[i - 1].id : TOPBAR_ZONE);
      if (i < rows.length - 1) ctx.focus.link(r.id, 'down', rows[i + 1].id);
    });
    const target = keep && rows.find((r) => r.id === keep.id);
    if (landing) {
      focusedOnce = true;
      autoFocus = null;
      ctx.focus.focus(landing.id, landing.zone.index);
    } else if (target) focusRowAt(ctx.focus, target, keep.index);
    else if (rows.length && (!focusedOnce || (autoFocus && hasActions))) {
      const actions = rows.find((r) => r.id === 'detailActions') || rows[0];
      focusedOnce = true;
      pageChoice = { id: actions.id, index: actions.zone.index };
      autoFocus = actions.id === 'detailActions' ? null : { id: actions.id, index: actions.zone.index };
      ctx.focus.focus(actions.id, actions.zone.index);
    }
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  /** Genres as [{ id, name }]: provider and TMDB spellings merged into the sidebar's keys, all clickable. */
  function genreItems() {
    return mergeGenres(meta && meta.genreList, entry && entry.genres, info && info.genre).map((g) => ({ id: g.key, name: g.name }));
  }

  /** A row of chips; the clickable ones form a horizontal focus zone that opens the matching browse view. */
  function renderChips(container, zoneId, chipItems, kind, next, label, open = null) {
    clear(container);
    if (chipItems.length) container.appendChild(createChipLabel(label));
    const nodes = chipItems.map((item) => createChip({ text: item.name, link: item.id !== undefined }));
    nodes.forEach((node) => container.appendChild(node));
    const links = chipItems.map((item, i) => ({ item, node: nodes[i] })).filter(({ item }) => item.id !== undefined && item.id !== null);
    if (!links.length) return;
    const zone = new FocusZone({
      id: zoneId,
      nodes: () => links.map((link) => link.node),
      model: new ListModel({ orientation: 'horizontal', getCount: () => links.length }),
      onFocus: (i) => {
        links[i].node.classList.add('focused');
        ensureVisible(container, { margin: 24 });
      },
      onBlur: (i) => links[i] && links[i].node.classList.remove('focused'),
      onActivate: (i) => {
        if (open) {
          open(links[i].item);
          return;
        }
        const section = { movie: 'movies', series: 'series', live: 'live' }[entry.type];
        ctx.router.push('browse', { type: entry.type, section, filter: { kind, id: String(links[i].item.id) } });
      },
    });
    next.push({ id: zoneId, zone });
  }

  function renderCategories(next) {
    renderChips(collectionsEl, 'detailCollections', collectionItems, 'collection', next, t('nav.collections'), (item) => ctx.router.push('collection', { id: item.id, section: params.section || 'collections' }));
    // The categories of each provider that has the title: "Categories <provider>" with several active, one line each.
    clear(categoriesEl);
    const bySlot = new Map();
    categoryItems.forEach((item) => {
      const { slot } = decodeCategory(item.id);
      if (!bySlot.has(slot)) bySlot.set(slot, []);
      bySlot.get(slot).push(item);
    });
    Array.from(bySlot.keys()).sort((a, b) => a - b).forEach((slot) => {
      const line = h('div', { class: 'detail-categories' });
      categoriesEl.appendChild(line);
      const label = names.size > 1 ? `${t('detail.categories')} ${names.get(slot) || ''}`.trim() : t('detail.categories');
      renderChips(line, slot ? `detailCategories${slot}` : 'detailCategories', bySlot.get(slot), 'category', next, label);
    });
    renderChips(tagsEl, 'detailGenres', entry.type === 'live' ? [] : genreItems(), 'genre', next, t('detail.genres'));
    renderRating(next); // under the categories and the genres
    renderDirectors(next);
    renderCompanies(next);
  }

  /**
   * The age rating (TMDB, the country of the language of the app), under the categories and the genres, before the director. Clickable when its age is known: the sidebar page
   * of the type, with the focus on that rating of its "Rating" group and its grid.
   */
  function renderRating(next) {
    clear(ratingEl);
    const value = entry.type === 'live' || !meta ? '' : meta.certification;
    if (!value) return;
    const age = ratingAge(value);
    // Named as in the sidebar ("TV-14" → "14+", "T" → "All ages"); a rating whose age is unknown as TMDB writes it.
    renderChips(ratingEl, 'detailRating', [{ id: age === null ? undefined : String(age), name: age === null ? value : ageLabel(age) }], 'rating', next, t('detail.certification'), (item) => {
      const section = { movie: 'movies', series: 'series' }[entry.type];
      ctx.router.push('browse', { type: entry.type, section, filter: { kind: 'rating', id: item.id }, focusSidebar: true });
    });
  }

  /** The person page of someone of this title (`kind`: 'person' | 'company'; `id`: TMDB's, or null: found by name in the provider's details). */
  function openPerson(kind, id, name, role = 'cast') {
    ctx.router.push('person', { kind, id: id || null, name, role, section: params.section });
  }

  /** Director(s), before the production companies: TMDB's, otherwise the provider's details. Clickable: their person page. */
  function renderDirectors(next) {
    const fromTmdb = entry.type === 'live' || !meta ? [] : meta.directorPeople || (meta.directors || []).map((name) => ({ id: null, name }));
    const list = entry.type === 'live' ? [] : fromTmdb.length ? fromTmdb : peopleFromInfo(info).director.map((name) => ({ id: null, name }));
    renderChips(directorEl, 'detailDirectors', list.map((p) => ({ id: p.id || p.name, name: p.name, tmdbId: p.id })), 'director', next, t('detail.director'), (item) => openPerson('person', item.tmdbId, item.name, 'director'));
  }

  /** Production companies (TMDB): clickable, their page. */
  function renderCompanies(next) {
    const list = entry.type === 'live' || !meta || !meta.companies ? [] : meta.companies;
    renderChips(companiesEl, 'detailCompanies', list.map((c) => ({ id: c.id || c.name, name: c.name, tmdbId: c.id })), 'company', next, t('detail.companies'), (item) => openPerson('company', item.tmdbId, item.name));
  }

  function renderCast(next) {
    clear(castEl);
    const people = castFrom(meta, info);
    if (entry.type === 'live') return;
    if (!people.length) {
      if (metaLoading || detailsLoading) skeletonRow(castEl, t('detail.cast'));
      return;
    }
    const carousel = createCarousel({
      id: 'detailCast',
      title: t('detail.cast'),
      className: 'cast',
      items: people.map((p) => ({ entry: { name: p.name, icon: p.photo, personId: p.id || null }, type: 'cast', meta: { subtitle: p.character, placeholder: 'user' } })),
      onOpen: (item) => openPerson('person', item.entry.personId, item.entry.name, 'cast'), // their page
    });
    castEl.appendChild(carousel.el);
    next.push({ id: 'detailCast', zone: carousel.zone, fill: carousel.fill });
  }

  function renderRelated(next) {
    clear(relatedEl);
    if (!related.length) {
      if (relatedLoading) skeletonRow(relatedEl, t('detail.related'));
      return;
    }
    const carousel = createCarousel({
      id: 'detailRelated',
      title: t('detail.related'),
      items: related.map((item) => ({ entry: item, type: item.type })),
      onOpen: (item) => ctx.openEntry(item.entry, { section: params.section }),
      onAdded: (list, made) => ctx.enrich && ctx.enrich(list.map((item) => item.entry), made, entry.type, true),
    });
    relatedEl.appendChild(carousel.el);
    next.push({ id: 'detailRelated', zone: carousel.zone, fill: carousel.fill });
    if (ctx.enrich) ctx.enrich(related.slice(0, carousel.cards.length), carousel.cards, entry.type, true);
  }

  function renderEpisodes(next, episodes) {
    clear(episodesEl);
    // While the provider's details are asked (with their retries): said so.
    if (entry.type === 'series' && detailsLoading) {
      skeletonRow(episodesEl, t('detail.episodes'));
      return;
    }
    if (entry.type !== 'series' || !info) return;
    if (!episodes.length && info.failed) {
      // The provider did not answer: said so, with Retry (not "no episodes").
      const retry = createButton({ label: t('detail.retry'), icon: 'refresh', variant: 'primary' });
      episodesEl.appendChild(createHint({ text: t('detail.episodesFailed') }));
      episodesEl.appendChild(h('div', { class: 'detail-retry' }, retry));
      next.push({
        id: 'detailRetry',
        zone: new FocusZone({
          id: 'detailRetry',
          nodes: () => [retry],
          model: new ListModel({ orientation: 'horizontal', getCount: () => 1 }),
          onFocus: () => {
            retry.classList.add('focused');
            ensureVisible(retry);
          },
          onBlur: () => retry.classList.remove('focused'),
          onActivate: () => retryDetails(),
        }),
      });
      return;
    }
    if (!episodes.length) {
      episodesEl.appendChild(createHint({ text: t('detail.noEpisodes') }));
      return;
    }
    const season = info.seasons[seasonIndex];
    const select = createSelectField({ id: 'detailSeason', label: '', text: seasonOptionLabel(season), onOpen: chooseSeason });
    episodesEl.appendChild(select.el);
    next.push({ id: 'detailSeason', zone: select.zone });
    const carousel = createCarousel({
      id: 'detailEpisodes',
      title: '',
      className: 'episodes',
      items: season.episodes.map((episode) => {
        const rec = records.find((r) => r.episodeKey === `s${episode.season}e${episode.number}`);
        return {
          episode,
          entry: { name: `${episode.number}. ${episode.title || t('detail.episode')}`, icon: episode.icon },
          type: 'episode',
          meta: {
            subtitle: episode.duration ? formatClock(episode.duration) : '',
            status: rec && rec.watched ? 'watched' : rec && rec.position > 0 ? 'partial' : null,
            progress: rec && !rec.watched && rec.duration ? rec.position / rec.duration : 0,
          },
        };
      }),
      // The focus lands on the episode that plays next, when it is in the season shown.
      startIndex: Math.max(0, season.episodes.indexOf(pickNextEpisode(episodes, records).episode)),
      onOpen: (item) => play({ list: episodes, startIndex: episodes.indexOf(item.episode) }),
    });
    episodesEl.appendChild(carousel.el);
    next.push({ id: 'detailEpisodes', zone: carousel.zone, fill: carousel.fill });
  }

  function isEntryWatched(episodes) {
    if (entry.type === 'series') {
      return episodes.length > 0 && episodes.every((ep) => records.some((r) => r.episodeKey === `s${ep.season}e${ep.number}` && r.watched));
    }
    return Boolean(records[0] && records[0].watched);
  }

  async function reloadRecords() {
    if (entry.type === 'series') records = (await ctx.watch.recentForEntry(entry.key)) || [];
    else {
      const rec = await ctx.watch.get(watchKey(providerId, entry.key));
      records = rec ? [rec] : [];
    }
    followWatchState();
  }

  /** The season shown (unless the user picked another one) is the one of the episode that plays next, as the watch state now stands. */
  function followWatchState() {
    if (entry.type === 'series' && info && info.seasons && info.seasons.length && !seasonChosen) {
      seasonIndex = seasonIndexOf(info.seasons, pickNextEpisode(flattenEpisodes(info.seasons), records).episode);
    }
  }

  /** "Rewind": the point reached in the movie, or the state of every episode of the series, back to the start; the focus goes back to Play. */
  async function rewind(record) {
    try {
      if (entry.type === 'series') {
        await ctx.watch.rewindSeries(providerId, entry.key);
        await reloadRecords();
      } else {
        const saved = await ctx.watch.rewind(record);
        records = records.map((r) => (r.key === saved.key ? saved : r));
      }
      if (destroyed) return;
      build();
      ctx.focus.focus('detailActions', 0);
      ctx.notices.success(t('notice.done'), { key: 'watched' });
    } catch (err) {
      log.warn('Rewind failed', err && err.message);
      ctx.notices.error(t('error.UNKNOWN'), { key: 'watched' });
    }
  }

  /** "Seen" button: marks the movie (or every episode) as watched, or forgets its history again. */
  async function toggleWatched(episodes, watched) {
    try {
      if (watched) await ctx.watch.clearEntry(providerId, entry.key);
      else {
        const base = { providerId, entryKey: entry.key, type: entry.type, title: data().title, icon: entry.icon || '' };
        const list = entry.type === 'series'
          ? episodes.map((ep) => ({ ...base, key: watchKey(providerId, entry.key, `s${ep.season}e${ep.number}`), episodeKey: `s${ep.season}e${ep.number}`, episodeTitle: ep.title, seriesDone: (meta && meta.episodes) || 1 }))
          : [{ ...base, key: watchKey(providerId, entry.key) }];
        // Shown as seen at once; the episodes are written (and Trakt told) in the background, then read again.
        const done = ctx.watch.markWatched(list);
        const marked = new Map(list.map((record) => [record.key, { ...record, position: 1, duration: 1, watched: true, updatedAt: Date.now() }]));
        records = Array.from(marked.values()).concat(records.filter((record) => !marked.has(record.key)));
        followWatchState();
        if (!destroyed) build();
        ctx.notices.success(t('notice.done'), { key: 'watched' });
        done
          .then(() => reloadRecords())
          .then(() => !destroyed && build())
          .catch((err) => log.warn('Mark watched failed', err && err.message));
        return;
      }
      await reloadRecords();
      if (!destroyed) build();
      ctx.notices.success(t('notice.done'), { key: 'watched' });
    } catch (err) {
      log.warn('Mark watched failed', err && err.message);
      ctx.notices.error(t('error.UNKNOWN'), { key: 'watched' });
    }
  }

  async function toggleFavorite() {
    try {
      favorite = await ctx.favorites.toggle(providerId, entry.key, entry.type);
      if (!destroyed) build();
      ctx.notices.success(t(favorite ? 'notice.added' : 'notice.removed'), { key: 'favorite' });
    } catch (err) {
      log.warn('Favorite failed', err && err.message);
      ctx.notices.error(t('error.UNKNOWN'), { key: 'favorite' });
    }
  }

  /** An admin marks the title as adult or not: it applies to every profile (a kids profile no longer sees it). */
  async function toggleAdult(adult) {
    try {
      await ctx.parental.mark(entry, !adult);
      if (ctx.pageCache) ctx.pageCache.clear(); // the cards read again (the lock on the poster)
      if (!destroyed) build();
      ctx.notices.success(t(adult ? 'detail.adultUnmarked' : 'detail.adultMarked'), { key: 'adult' });
    } catch (err) {
      log.warn('Adult mark failed', err && err.message);
      ctx.notices.error(t('error.UNKNOWN'), { key: 'adult' });
    }
  }

  function build() {
    if (!entry) return;
    const next = [];
    const episodes = entry.type === 'series' && info && info.seasons ? flattenEpisodes(info.seasons) : [];

    // Version dropdown, right under the subtitle and before the plot.
    clear(versionEl);
    if ((entry.type === 'movie' || entry.isGroup) && entry.members.length > 1) {
      const select = createSelectField({ id: 'detailVersion', label: '', text: `${streamLabel(selectedMember, names)} (${entry.members.length})`, onOpen: chooseStream });
      versionEl.appendChild(select.el);
      next.push({ id: 'detailVersion', zone: select.zone });
    }

    // Icon-only buttons. Films and series: Play (from the point reached, if any), Restart (only then: from the start), Watched, Trailer,
    // Favourite, Add to a collection. Channels: Play, Favourite, Add to a collection, then their own (network, merge / group / ungroup).
    // A button whose action is done shows the opposite one in the same place (Not watched, Remove from favourites).
    const buttons = [];
    let note = '';
    let canResume = false;
    let resumeRecord = null; // the movie's, or the episode's that plays next
    let startIndex = 0;
    if (entry.type === 'series') {
      if (episodes.length) {
        const pick = pickNextEpisode(episodes, records);
        startIndex = episodes.indexOf(pick.episode);
        canResume = Boolean(pick.record && shouldResume(pick.record.position, pick.record.duration));
        resumeRecord = pick.record;
        note = `S${pick.episode.season}E${pick.episode.number}${canResume ? ` · ${formatClock(pick.record.position)}` : ''}`;
        buttons.push({ id: 'play', icon: 'play', label: t('detail.play'), run: () => play({ list: episodes, startIndex }) });
      }
    } else {
      const record = records[0];
      canResume = Boolean(record && shouldResume(record.position, record.duration));
      resumeRecord = record;
      if (canResume) note = formatClock(record.position);
      buttons.push({ id: 'play', icon: 'play', label: t('detail.play'), run: () => play(entry.type === 'live' ? { restart: true } : {}) });
    }
    // Rewind (only with a state: a point reached; for a series any episode started or watched): the state goes back to the start (also on
    // Trakt), nothing plays; Play then starts from the beginning (a series from its first episode).
    const seriesState = entry.type === 'series' && records.some((r) => r.watched || r.position > 0);
    if (canResume || seriesState) buttons.push({ id: 'rewind', icon: 'rewind', label: t('detail.rewind'), run: () => rewind(resumeRecord) });
    const watched = isEntryWatched(episodes);
    if (buttons.length && entry.type !== 'live') {
      buttons.push({ id: 'watched', icon: 'check', active: watched, label: watched ? t('detail.unwatched') : t('detail.watched'), run: () => toggleWatched(episodes, watched) });
    }
    // The trailer: TMDB's in the language of the app (dubbed), otherwise the provider's (often the English one), otherwise TMDB's other.
    const localTrailer = meta && meta.trailerLocal ? meta.trailerKey : '';
    const trailerId = localTrailer || (info && youtubeId(info.trailer)) || (meta && meta.trailerKey) || '';
    if (buttons.length && trailerId && trailers.available) buttons.push({ id: 'trailer', icon: 'trailer', label: t('detail.trailer'), run: () => playTrailer(trailerId) });
    if (buttons.length) {
      buttons.push({ id: 'favorite', icon: 'heart', active: favorite, label: favorite ? t('detail.unfavorite') : t('detail.favorite'), run: toggleFavorite });
    }
    if (buttons.length) {
      buttons.push({ id: 'collection', icon: 'collectionAdd', label: t('collections.add'), run: async () => {
        if (await addToCollection(ctx, { providerId, entry }) && !destroyed) await loadCollections();
      } });
    }
    if (buttons.length && entry.type === 'live') {
      if (entry.networkKey) buttons.push({ id: 'network', icon: 'network', label: t('networks.open'), run: () => ctx.router.push('network', { key: entry.networkKey, section: params.section }) });
      else if (networkChoices.length) buttons.push({ id: 'networkAdd', icon: 'networkAdd', label: t('networks.add'), run: addToNetwork });
    }
    if (buttons.length && entry.type === 'live' && !entry.isGroup && !entry.groupKey && mergeAvailable) {
      buttons.push({ id: 'merge', icon: 'merge', label: t('merge.title'), run: mergeChannel });
    }
    if (buttons.length && entry.type === 'live' && !entry.isGroup && entry.groupKey) {
      buttons.push({ id: 'group', icon: 'group', label: t('merge.openGroup'), run: openGroup });
    }
    if (buttons.length && entry.isGroup && selectedMember && manualIds.has(selectedMember.id)) {
      buttons.push({ id: 'ungroup', icon: 'remove', label: t('merge.remove'), run: ungroupChannel });
    }
    // Only an admin: mark the title as adult, or (already adult, by the app or by hand) as not adult. Last, after the others.
    if (buttons.length && ctx.profile && ctx.profile.admin && ctx.parental && ctx.parental.mark) {
      const adult = ctx.parental.isAdult(entry);
      buttons.push({ id: 'adult', icon: 'adult', active: adult, label: adult ? t('detail.unmarkAdult') : t('detail.markAdult'), run: () => toggleAdult(adult) });
    }
    buttons.note = note;
    if (buttons.length) next.push({ id: 'detailActions', zone: createActions(buttons, 0) });
    else clear(actionsEl);

    renderCategories(next);
    renderEpg(next);
    renderEpisodes(next, episodes);
    renderCast(next);
    renderRelated(next);
    setRows(next);
  }

  /** The names of the providers that have this title (its versions), only with more than one provider active. */
  function titleProviders() {
    if (!entry || names.size < 2) return [];
    const ids = entry.members && entry.members.length ? entry.members.map((m) => m.id) : [entry.defaultId];
    return Array.from(new Set(ids.map((id) => decodeId(id).slot))).sort((x, y) => x - y).map((slot) => names.get(slot)).filter(Boolean);
  }

  function fillText() {
    poster.classList.toggle('square', Boolean(entry && entry.type === 'live'));
    const d = data();
    titleEl.textContent = d.title;
    clear(metaEl);
    // Enriched by TMDB (its metadata is here): its logo first.
    const parts = (meta ? [{ kind: 'tmdb' }] : []).concat(detailMetaParts({ type: entry && entry.type, ...d, providers: titleProviders() }));
    parts.forEach((part, i) => {
      if (i > 0) metaEl.appendChild(createMetaSeparator());
      metaEl.appendChild(part.kind === 'tmdb' ? createMetaTmdb() : part.kind === 'rating' ? createMetaRating(part.text) : createMetaText(part.text));
    });
    plotEl.textContent = (meta && meta.overview) || (info && info.plot) || '';
    const logo = entry && entry.isGroup && selectedMember && selectedMember.icon ? selectedMember.icon : entry && entry.icon;
    const img = (meta && meta.poster) || (info && info.cover) || logo;
    if (img && img !== posterUrl) {
      posterUrl = img;
      clear(poster);
      poster.classList.add('loading');
      const node = h('img', { src: img, alt: '', referrerpolicy: 'no-referrer' });
      node.addEventListener('load', () => poster.classList.remove('loading'));
      node.addEventListener('error', () => {
        node.remove();
        poster.classList.remove('loading');
      });
      poster.appendChild(node);
    } else if (!img && !el.classList.contains('loading') && !poster.querySelector('.card-placeholder')) {
      // No picture anywhere (provider nor TMDB): the type's icon, as on the cards, instead of the loading sweep for ever.
      posterUrl = '';
      clear(poster);
      poster.classList.remove('loading');
      poster.appendChild(createPlaceholder({ icon: entry && entry.type === 'live' ? 'network' : 'trailer' }));
    }
    showBackdrop((info && info.backdrop) || (meta && meta.backdrop));
  }

  /** Full-width picture behind the page (provider's own, otherwise TMDB's), faded in once it has loaded. */
  function showBackdrop(url) {
    if (!url || backdropUrl === url) return;
    backdropUrl = url;
    const probe = new Image();
    probe.onload = () => {
      if (destroyed || backdropUrl !== url) return;
      backdropEl.style.backgroundImage = cssUrl(url);
      backdropEl.classList.add('visible');
    };
    probe.src = url;
  }

  /**
   * The provider's details of the title, asked again twice when the provider does not answer (a slow provider, a TV busy downloading):
   * a failure is never shown as "no episodes".
   */
  function fetchDetails() {
    return withRetry('Details', () => (entry.type === 'series' ? ctx.details.series(entry.defaultId) : entry.type === 'movie' ? ctx.details.vod(entry.defaultId) : Promise.resolve({})));
  }

  /** A request to another site (the provider, TMDB) asked up to three times, 2.5 s then 5 s apart, while the page is open. */
  async function withRetry(label, ask) {
    let lastError = null;
    for (let attempt = 0; attempt < 3 && !destroyed; attempt += 1) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, attempt * 2500));
      try {
        return await ask();
      } catch (err) {
        lastError = err;
        log.warn(`${label} attempt ${attempt + 1} failed`, err && err.message);
      }
    }
    throw lastError || new Error(`${label} not loaded`);
  }

  /** The placeholder of a carousel that is being loaded: its title, then cards that pulse. */
  function skeletonRow(host, title) {
    host.appendChild(skeletonCarousel(title, 6));
  }

  /** Retry on the page: the details asked again, the episodes shown once they arrive. */
  async function retryDetails() {
    detailsLoading = true;
    build();
    try {
      info = { ...(await fetchDetails()) };
    } catch {
      info = { ...(info || {}), failed: true };
      ctx.notices.error(t('detail.episodesFailed'), { key: 'details' });
    }
    detailsLoading = false;
    if (!destroyed) build();
  }

  async function load() {
    const current = await ctx.active.get();
    if (!current || destroyed) return;
    providerId = current.provider.id;
    names = sourceNames(current);
    db = current.db;
    entry = await getEntry(current.db, params.entryKey);
    if (!entry || destroyed) return;
    selectedMember = entry.members.find((m) => m.id === entry.defaultId) || entry.members[0];
    // The provider's details start downloading at once; the local reads run side by side (they used to wait for each other).
    detailsLoading = entry.type === 'series' || entry.type === 'movie';
    metaLoading = Boolean(ctx.meta) && entry.type !== 'live';
    relatedLoading = Boolean(ctx.suggestions) && entry.type !== 'live';
    const detailsJob = fetchDetails();
    detailsJob.catch(() => undefined); // handled below, where it is awaited
    const isLive = entry.type === 'live';
    const [categories, isFavorite, collectionList, settingsNow, manual, networks] = await Promise.all([
      listCategories(current.db, entry.type).catch((err) => {
        log.warn('Categories failed', err && err.message);
        return null;
      }),
      ctx.favorites.has(providerId, entry.key),
      ctx.collections ? ctx.collections.list(providerId) : Promise.resolve([]),
      isLive && ctx.liveGrouping ? ctx.settings.get() : Promise.resolve(null),
      isLive && ctx.liveGrouping ? ctx.liveGrouping.manual(providerId) : Promise.resolve(manualIds),
      isLive ? listNetworks(db).catch(() => []) : Promise.resolve([]),
    ]);
    if (destroyed) return;
    if (categories) {
      categoryNames = new Map(categories.map((c) => [c.id, c.name]));
      updateCategoryItems();
    }
    fillText();
    favorite = isFavorite;
    if (ctx.collections) collectionItems = collectionList.filter((c) => c.entryKeys.includes(entry.key)).map((c) => ({ id: c.id, name: c.name }));
    mergeAvailable = settingsNow ? settingsNow.liveGrouping : false;
    manualIds = manual;
    if (isLive) networkChoices = networks.map((n) => ({ key: n.key, name: n.name, networkId: n.networkId }));
    await reloadRecords();
    build();

    // Slow parts arrive later and refresh the page in place.
    try {
      info = { ...(await detailsJob) };
      // The people the provider names (the person page without TMDB): kept for this title at once.
      if (db && (entry.type === 'movie' || entry.type === 'series')) writePeople(db, entry, info).catch(() => undefined);
    } catch (err) {
      log.warn('Details failed', err && err.message);
      info = { ...(info || {}), failed: true }; // not "no episodes": the provider did not answer (Retry asks again)
    }
    detailsLoading = false;
    if (destroyed) return;
    el.classList.remove('loading');
    if (isEmptySeries(entry, info)) {
      // The provider lists the series but serves no episode: it leaves the catalog (grids, search, continue watching).
      markUnavailable(db, entry.key)
        .then(() => {
          log.info(`Series without episodes taken out of the catalog: ${entry.key}`);
          ctx.catalogChanged();
          ctx.notices.info(t('detail.unavailable'), { key: 'unavailable' });
        })
        .catch((err) => log.warn('Unavailable mark failed', err && err.message));
    }
    followWatchState();
    fillText();
    build();
    if (ctx.meta) {
      try {
        meta = await withRetry('Metadata', () => ctx.meta.forEntry(entry));
      } catch (err) {
        log.warn('Metadata failed', err && err.message);
      }
      metaLoading = false;
      if (destroyed) return;
      fillText();
      build();
    }
    if (ctx.suggestions && entry.type !== 'live') {
      try {
        related = await withRetry('Related', () => ctx.suggestions.forEntry(entry, { tmdbId: meta && meta.tmdbId, limit: 200 }));
      } catch (err) {
        log.warn('Related failed', err && err.message);
      }
      relatedLoading = false;
      if (destroyed) return;
      build();
    }
    if (entry.type === 'live' && ctx.epg) loadEpg();
  }

  /** The programmes of the next 24 hours (same data as the guide grid) and the ones whose viewing is scheduled. */
  let epgList = [];
  let scheduledIds = new Set();
  const programmeItem = (p) => ({ providerId, entryKey: entry.key, entryName: entry.name, channelId: entry.epgChannelId, title: p.title, start: p.start, stop: p.stop });

  async function refreshScheduled() {
    const list = ctx.schedules ? await ctx.schedules.list(providerId) : [];
    scheduledIds = new Set(list.map(scheduleId));
  }

  async function loadEpg() {
    try {
      // Catch-up: with the provider keeping the channel's past, its past programmes are listed by day above the one on (as far back as kept).
      epgList = ctx.epg.around ? await ctx.epg.around(entry.epgChannelId, entry.archive || 0) : await ctx.epg.upcoming(entry.epgChannelId);
      await refreshScheduled();
      if (destroyed || !epgList.length) return;
      // Opened from the guide on a past programme: the list of its day, the focus on it.
      if (landOn !== null && epgDay === null) {
        const chosen = epgList.find((p) => p.start === landOn);
        if (chosen && chosen.stop <= Date.now()) epgDay = dayKey(chosen.start);
      }
      build();
    } catch (err) {
      log.warn('EPG failed', err && err.message);
    }
  }

  /**
   * The schedule: one row per past day kept by the provider (catch-up), oldest first, then the programme on and the next ones. OK on a day
   * shows its programmes ("Schedule 10/11/2026"; Back comes back to the day); OK on a programme opens its actions.
   */
  function epgItems(at) {
    if (epgDay !== null) return epgList.filter((p) => p.stop <= at && dayKey(p.start) === epgDay).map((p) => ({ p }));
    const days = [];
    epgList.forEach((p) => {
      if (p.stop > at) return;
      const key = dayKey(p.start);
      if (!days.some((d) => d.day === key)) days.push({ day: key, start: p.start });
    });
    return days.concat(epgList.filter((p) => p.stop > at).map((p) => ({ p })));
  }

  function openDay(key) {
    epgDay = key;
    build();
    ctx.focus.focus('detailEpg', 0); // the first programme of the day
  }

  /** Back on a day's programmes: the schedule again, the focus on that day. */
  function closeDay() {
    const key = epgDay;
    epgDay = null;
    build();
    const index = epgItems(Date.now()).findIndex((item) => item.day === key);
    ctx.focus.focus('detailEpg', Math.max(0, index));
  }

  /** The programme list as a focusable list: OK opens its actions (schedule the viewing, or cancel it). */
  function renderEpg(next) {
    clear(epgEl);
    if (!epgList.length) return;
    const at = Date.now();
    const items = epgItems(at);
    if (!items.length) {
      epgDay = null;
      renderEpg(next);
      return;
    }
    const firstDay = epgDay !== null ? items[0].p.start : 0;
    epgEl.appendChild(createHeading({ text: epgDay !== null ? t('detail.epgDay', { date: formatDate(firstDay, i18n.getLocale()) }) : t('detail.epg') }));
    const nodes = items.map((item) => {
      if (item.day) {
        return h(
          'div',
          { class: 'epg-row epg-day past' },
          h('span', { class: 'epg-time', text: new Date(item.start).toLocaleDateString(i18n.getLocale(), { weekday: 'short' }) }),
          h('span', { class: 'epg-title', text: formatDate(item.start, i18n.getLocale()) }),
          icon('chevronRight', 'epg-day-open'),
        );
      }
      const p = item.p;
      return h(
        'div',
        { class: `epg-row${p.start <= at && p.stop > at ? ' now' : ''}${p.stop <= at ? ' past' : ''}` },
        h('span', { class: 'epg-time', text: epgDay !== null ? formatClockTime(new Date(p.start), 'auto', i18n.getLocale()) : programmeTime(p.start, at) }),
        h('span', { class: 'epg-title', text: p.title }),
        scheduledIds.has(scheduleId(programmeItem(p))) ? icon('scheduled', 'epg-scheduled') : null,
      );
    });
    nodes.forEach((node) => epgEl.appendChild(node));
    const zone = new FocusZone({
      id: 'detailEpg',
      nodes: () => nodes,
      model: new ListModel({ orientation: 'vertical', getCount: () => nodes.length }),
      onFocus: (i) => {
        nodes[i].classList.add('focused');
        ensureVisible(nodes[i], { margin: 120 });
      },
      onBlur: (i) => nodes[i] && nodes[i].classList.remove('focused'),
      onActivate: (i) => {
        const item = items[i];
        if (!item) return undefined;
        if (item.day) return openDay(item.day);
        return programmeActions(item.p).catch((err) => log.warn('Programme action failed', err && err.message));
      },
    });
    // The focus enters the list on the programme opened from the guide (past or future), otherwise on the one on now (after the days);
    // a day's list starts on its first programme.
    const programmes = items.filter((item) => item.p).map((item) => item.p);
    const offset = items.length - programmes.length;
    if (landOn !== null) zone.index = offset + landingIndex(programmes, landOn);
    else zone.index = epgDay !== null ? 0 : offset + landingIndex(programmes, at);
    next.push({ id: 'detailEpg', zone });
  }

  /** "21:00", or "Mon 21:00" for a programme of another day (the list goes back days with catch-up). */
  function programmeTime(start, at) {
    const time = formatClockTime(new Date(start), 'auto', i18n.getLocale());
    if (new Date(start).toDateString() === new Date(at).toDateString()) return time;
    return `${new Date(start).toLocaleDateString(i18n.getLocale(), { weekday: 'short' })} ${time}`;
  }

  /** The stream whose provider keeps a programme started at `start` (the version chosen first), or null. */
  function archiveStreamId(start, at) {
    const keeps = (days) => days > 0 && at - start < days * 24 * 3600 * 1000;
    const members = entry.members || [];
    if (selectedMember && keeps(selectedMember.archive)) return selectedMember.id;
    const member = members.find((m) => keeps(m.archive));
    if (member) return member.id;
    return !members.length && keeps(entry.archive) ? entry.defaultId : null;
  }

  async function programmeActions(p) {
    // A programme on now: OK plays the channel, as the play button does.
    const at = Date.now();
    if (p.start <= at && p.stop > at) {
      play({ restart: true });
      return;
    }
    // A past programme: from the provider's archive (catch-up), when it keeps it.
    if (p.stop <= at) {
      const id = archiveStreamId(p.start, at);
      if (!id) {
        ctx.notices.info(t('detail.catchupMissing'), { key: 'catchup' });
        return;
      }
      ctx.router.push('player', {
        type: 'live',
        catchup: { start: p.start, stop: p.stop, channel: data().title },
        entryKey: entry.key,
        title: p.title,
        icon: entry.icon,
        playlist: [{ id, ext: '', title: '' }],
        index: 0,
        epgChannelId: entry.epgChannelId,
        section: params.section,
      });
      return;
    }
    if (!ctx.schedules) return;
    const item = programmeItem(p);
    const scheduled = scheduledIds.has(scheduleId(item));
    if (!scheduled && p.start <= Date.now() + LEAD_MS) {
      ctx.notices.info(t('schedule.started'), { key: 'schedule' });
      return;
    }
    const option = scheduled ? { label: t('schedule.cancel'), value: 'cancel', icon: 'unschedule' } : { label: t('schedule.add'), value: 'add', icon: 'schedule' };
    const value = await ctx.dialogs.choose({ title: t('detail.actions'), options: [option] });
    if (!value || destroyed) return;
    try {
      if (value === 'add') {
        await ctx.schedules.add(item);
        ctx.notices.success(t('schedule.added'), { key: 'schedule' });
        // The first time: the permissions of the system's alerts (notifications, exact alarms), where the platform has them.
        if (ctx.scheduleAlerts) await ctx.scheduleAlerts.prepare();
      } else {
        await ctx.schedules.remove(item);
        ctx.notices.info(t('schedule.removed'), { key: 'schedule' });
      }
    } catch (err) {
      if (err && err.code === 'CONFLICT') ctx.notices.error(t('schedule.conflict'), { key: 'schedule' });
      else throw err;
    }
    await refreshScheduled();
    if (!destroyed) build(); // the icon appears / goes, the focus stays on the programme
  }

  return {
    /** Down from the top bar: the first row of the page (the actions), where its focus was. */
    enterFromBar: () => rows.length > 0 && ctx.focus.focus(rows[0].id),
    el,
    mount() {
      load().catch((err) => log.warn('Detail load failed', err && err.message));
    },
    destroy() {
      destroyed = true;
      rows.forEach((r) => ctx.focus.unregister(r.id));
      rows = [];
    },
    /** Back on a day's programmes: the schedule of the channel again (a second Back leaves the page). */
    onBack() {
      if (epgDay === null) return false;
      closeDay();
      return true;
    },
    /** Where the focus was (a card of a row, a button), to land on it again when the page comes back; the day the schedule showed. */
    saveState: () => ({ focus: savedRowFocus(ctx.focus, rows.map((r) => r.id)), epgDay }),
    restoreState(state) {
      if (state && state.epgDay && state.epgDay !== epgDay) {
        epgDay = state.epgDay;
        if (epgList.length) build();
      }
      restoredFocus = (state && state.focus) || null;
      if (!restoredFocus) return;
      const row = rows.find((r) => r.id === restoredFocus.id);
      if (row) {
        // The rows are there already (the page was built before this call).
        focusRowAt(ctx.focus, row, restoredFocus.index);
        restoredFocus = null;
      }
    },
  };
}

export { isWatched };
