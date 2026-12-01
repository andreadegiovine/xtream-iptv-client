import { getEntry } from '../../../services/catalogQuery.js';
import { readGuideIndex } from '../../../services/guideIndex.js';
import { genreKey } from '../../../services/epgChannels.js';
import { createEpgGuide, floorHalfHour, nextProgramme, PAST_MS, SPAN_MS } from '../../components/epgGuide.js';
import { applyGuideLayout, moveInLayout, hideInLayout } from '../../../services/guideLayout.js';
import { t } from '../../../i18n/index.js';
import { log } from '../../../core/logger.js';

/** The programmes of `list` (a channel's) that belong to the guide genre `key` (the category belongs to the programme, not the channel). */
export function programmesOfGenre(list, key) {
  return list.filter((p) => (p.categories || []).some((name) => genreKey(name) === key));
}

/** The programmes scheduled on the channel `id`, as the guide draws them. */
export function scheduledProgrammes(list, id) {
  return list.filter((s) => s.channelId === id).map((s) => ({ start: s.start, stop: s.stop, title: s.title }));
}

/**
 * The guides of the Live TV page (browsePage.js): the whole guide, the guide of a genre and the scheduled programmes; their rows and
 * programmes, read once per view (forget() when the guide is downloaded again). `page` gives what is needed of the page: db(),
 * providerId(), byKeys(keys), timeFormat(), genreRowKeys(key), isScheduled(entry, programme), guide() (the guide on screen), setCount(key,
 * n) and section.
 */
export function createBrowseGuides({ ctx, type, page }) {
  let rowsJob = null;
  let genreJob = null;

  /**
   * The rows of the guide: groups and channels with at least one programme in the hours shown (the others are left out), as the user
   * arranged them (removed ones out, order kept). Read once, again when the guide is downloaded or the arrangement changes.
   */
  const guideList = () =>
    rowsJob ||
    (rowsJob = (async () => {
      const from = floorHalfHour(Date.now()) - PAST_MS;
      const withGuide = ctx.epg && ctx.epg.channelsWithGuide ? await ctx.epg.channelsWithGuide(from, from + PAST_MS + SPAN_MS) : new Set();
      // The row list is a small record written with the catalog: only the entries of the rows on screen are read (see loadRows).
      const rows = (await readGuideIndex(page.db())).filter((row) => withGuide.has(row.epgChannelId));
      return applyGuideLayout(rows, await ctx.guideLayout.read(page.providerId(), page.db()));
    })());

  /** The scheduled programmes of this provider, and the rows of their channels (the "scheduled" view). */
  async function scheduledRows() {
    const list = ctx.schedules ? await ctx.schedules.list(page.providerId()) : [];
    const keys = Array.from(new Set(list.map((s) => s.entryKey)));
    const rows = [];
    for (const key of keys) {
      const entry = await getEntry(page.db(), key);
      if (entry) rows.push(entry);
    }
    return { list, rows };
  }

  /** OK held on a row of the guide: removed, or moved up / down (saved in the provider database). */
  async function onRowAction(id, entry) {
    const list = await guideList();
    const layout = await ctx.guideLayout.read(page.providerId(), page.db());
    const guide = page.guide();
    if (id === 'remove') {
      await ctx.guideLayout.save(page.providerId(), hideInLayout(layout, entry.key));
      rowsJob = null;
      await guide.reload({ row: list.findIndex((r) => r.key === entry.key) });
      page.setCount('guide:', (await guideList()).length);
      return;
    }
    const moved = moveInLayout(list, layout, entry.key, id === 'up' ? -1 : 1);
    if (!moved) return;
    await ctx.guideLayout.save(page.providerId(), moved.layout);
    rowsJob = null;
    await guide.reload({ row: moved.row, keepRowMode: true });
  }

  /**
   * A genre of the guide: the rows (groups and channels in no group) with at least one programme of that category in the hours shown, and
   * those programmes only. Read once per view.
   */
  function genreGuide(key) {
    if (genreJob && genreJob.key === key) return genreJob.promise;
    const promise = (async () => {
      const from = floorHalfHour(Date.now()) - PAST_MS;
      const to = from + PAST_MS + SPAN_MS;
      const keys = new Set(page.genreRowKeys(key) || []);
      const candidates = (await readGuideIndex(page.db())).filter((row) => keys.has(row.key));
      const ids = Array.from(new Set(candidates.map((row) => row.epgChannelId)));
      const all = ctx.epg && ctx.epg.programmesBetween ? await ctx.epg.programmesBetween(ids, from, to) : new Map();
      const programmes = new Map();
      all.forEach((list, id) => {
        const mine = programmesOfGenre(list, key);
        if (mine.length) programmes.set(id, mine);
      });
      const rows = applyGuideLayout(candidates.filter((row) => programmes.has(row.epgChannelId)), await ctx.guideLayout.read(page.providerId(), page.db()));
      return { rows, programmes };
    })();
    genreJob = { key, promise };
    return promise;
  }

  /** The guide of a view: 'guide' (`pastMs`: how far back, catch-up), 'scheduled' or 'epgGenre:<key>'. */
  function make(kind, pastMs = 0) {
    const common = {
      // The channel page opens with the focus on the programme the guide was on.
      onOpen: (entry, row, programme) => ctx.openEntry(entry, programme ? { section: page.section, programme: programme.start } : { section: page.section }),
      getTimeFormat: () => page.timeFormat(),
      enrich: ctx.enrich ? (list, guideCards) => ctx.enrich(list, guideCards, type) : null,
      isScheduled: (entry, programme) => page.isScheduled(entry, programme),
    };
    if (kind.indexOf('epgGenre:') === 0) {
      // Only the programmes of that category, on the rows that have some; the focus moves only between them, across and down.
      const key = kind.slice('epgGenre:'.length);
      return createEpgGuide({
        ...common,
        emptyText: '',
        pickSegment: nextProgramme, // the programme of the category closest to now
        programmesOnly: true,
        loadRows: async (offset, limit) => ({ entries: await page.byKeys((await genreGuide(key)).rows.slice(offset, offset + limit).map((row) => row.key)) }),
        countRows: async () => (await genreGuide(key)).rows.length,
        programmes: async (ids) => {
          const { programmes } = await genreGuide(key);
          return new Map(ids.map((id) => [id, programmes.get(id) || []]));
        },
      });
    }
    if (kind === 'scheduled') {
      // Only the scheduled programmes, on the rows of their channels; the rest of the axis stays empty.
      return createEpgGuide({
        ...common,
        emptyText: '',
        pickSegment: nextProgramme, // the scheduled programme closest to now
        programmesOnly: true, // the focus moves only between scheduled programmes
        loadRows: async (offset, limit) => ({ entries: (await scheduledRows()).rows.slice(offset, offset + limit) }),
        countRows: async () => (await scheduledRows()).rows.length,
        programmes: async (ids) => {
          const { list } = await scheduledRows();
          return new Map(ids.map((id) => [id, scheduledProgrammes(list, id)]));
        },
      });
    }
    return createEpgGuide({
      ...common,
      pastMs, // catch-up: the past programmes of the channels with an archive, with Left
      loadRows: async (offset, limit) => ({ entries: await page.byKeys((await guideList()).slice(offset, offset + limit).map((row) => row.key)) }),
      countRows: async () => (await guideList()).length,
      programmes: (ids, from, to) => (ctx.epg && ctx.epg.programmesBetween ? ctx.epg.programmesBetween(ids, from, to) : Promise.resolve(new Map())),
      // OK held on a row: from the right, remove it, move it up, move it down (saved in the provider database).
      rowActions: [
        { id: 'down', icon: 'moveDown', label: t('epg.moveDown') },
        { id: 'up', icon: 'moveUp', label: t('epg.moveUp') },
        { id: 'remove', icon: 'remove', label: t('epg.removeRow') },
      ],
      defaultRowAction: 1,
      onRowAction: (id, entry) => onRowAction(id, entry).catch((err) => log.warn('Guide row action failed', err && err.message)),
    });
  }

  return {
    guideList,
    make,
    /** The guide was downloaded again: rows and genre programmes are read again. */
    forget() {
      rowsJob = null;
      genreJob = null;
    },
  };
}
