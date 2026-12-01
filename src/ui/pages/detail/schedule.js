import { h } from '../../dom.js';
import { createHeading } from '../../atoms/heading.js';
import { scheduleId, LEAD_MS } from '../../../services/scheduledViewing.js';
import { formatClockTime } from '../../../core/clock.js';
import { formatDate } from '../../../core/format.js';
import { t, i18n } from '../../../i18n/index.js';
import { icon } from '../../icons.js';
import { FocusZone } from '../../focus/FocusManager.js';
import { ListModel } from '../../focus/models.js';
import { ensureVisible } from '../../scroll.js';
import { clearNode } from '../../lazyImage.js';
import { log } from '../../../core/logger.js';
import { landingIndex } from './model.js';

/** The day of an instant on the TV ('2026-11-10'). */
export const dayKey = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * The rows of the schedule at `at`: with no day chosen, one row per past day kept by the provider (catch-up), oldest first ({ day,
 * start }), then the programme on and the next ones ({ p }); with a day chosen (`day`), that day's past programmes.
 */
export function scheduleItems(list, day, at) {
  if (day !== null) return list.filter((p) => p.stop <= at && dayKey(p.start) === day).map((p) => ({ p }));
  const days = [];
  list.forEach((p) => {
    if (p.stop > at) return;
    const key = dayKey(p.start);
    if (!days.some((d) => d.day === key)) days.push({ day: key, start: p.start });
  });
  return days.concat(list.filter((p) => p.stop > at).map((p) => ({ p })));
}

/** "21:00", or "Mon 21:00" for a programme of another day (the list goes back days with catch-up). */
export function programmeTime(start, at, locale = i18n.getLocale()) {
  const time = formatClockTime(new Date(start), 'auto', locale);
  if (new Date(start).toDateString() === new Date(at).toDateString()) return time;
  return `${new Date(start).toLocaleDateString(locale, { weekday: 'short' })} ${time}`;
}

/** The stream whose provider keeps a programme started at `start` (the version chosen first, then any version), or null. */
export function archiveStreamId(entry, selectedMember, start, at) {
  const keeps = (days) => days > 0 && at - start < days * 24 * 3600 * 1000;
  const members = entry.members || [];
  if (selectedMember && keeps(selectedMember.archive)) return selectedMember.id;
  const member = members.find((m) => keeps(m.archive));
  if (member) return member.id;
  return !members.length && keeps(entry.archive) ? entry.defaultId : null;
}

/**
 * The schedule of a live channel on its title page (detailPage.js): the past days kept by the provider and the programmes to come; OK on
 * a day lists its programmes (Back comes back), OK on a programme plays it (on now), plays it from the archive (past) or schedules the
 * viewing (future). `page` gives what the schedule needs of the page: entry(), providerId(), selectedMember(), title(), landOn(),
 * isDestroyed(), build() (the rows again) and play(options).
 */
export function createDetailSchedule({ ctx, params, host, page }) {
  let list = [];
  let scheduledIds = new Set();
  let day = null; // the past day shown ('2026-11-10'), or null: the days, the one on and the next

  const programmeItem = (p) => {
    const entry = page.entry();
    return { providerId: page.providerId(), entryKey: entry.key, entryName: entry.name, channelId: entry.epgChannelId, title: p.title, start: p.start, stop: p.stop };
  };

  async function refreshScheduled() {
    const scheduled = ctx.schedules ? await ctx.schedules.list(page.providerId()) : [];
    scheduledIds = new Set(scheduled.map(scheduleId));
  }

  async function load() {
    try {
      const entry = page.entry();
      // Catch-up: with the provider keeping the channel's past, its past programmes are listed by day above the one on (as far back as kept).
      list = ctx.epg.around ? await ctx.epg.around(entry.epgChannelId, entry.archive || 0) : await ctx.epg.upcoming(entry.epgChannelId);
      await refreshScheduled();
      if (page.isDestroyed() || !list.length) return;
      // Opened from the guide on a past programme: the list of its day, the focus on it.
      const landOn = page.landOn();
      if (landOn !== null && day === null) {
        const chosen = list.find((p) => p.start === landOn);
        if (chosen && chosen.stop <= Date.now()) day = dayKey(chosen.start);
      }
      page.build();
    } catch (err) {
      log.warn('EPG failed', err && err.message);
    }
  }

  function openDay(key) {
    day = key;
    page.build();
    ctx.focus.focus('detailEpg', 0); // the first programme of the day
  }

  /** Back on a day's programmes: the schedule again, the focus on that day. */
  function closeDay() {
    const key = day;
    day = null;
    page.build();
    const index = scheduleItems(list, day, Date.now()).findIndex((item) => item.day === key);
    ctx.focus.focus('detailEpg', Math.max(0, index));
  }

  /** The programme list as a focusable list, its zone pushed to `next`. */
  function render(next) {
    clearNode(host);
    if (!list.length) return;
    const at = Date.now();
    const items = scheduleItems(list, day, at);
    if (!items.length) {
      day = null;
      render(next);
      return;
    }
    const locale = i18n.getLocale();
    const firstDay = day !== null ? items[0].p.start : 0;
    host.appendChild(createHeading({ text: day !== null ? t('detail.epgDay', { date: formatDate(firstDay, locale) }) : t('detail.epg') }));
    const nodes = items.map((item) => {
      if (item.day) {
        return h(
          'div',
          { class: 'epg-row epg-day past' },
          h('span', { class: 'epg-time', text: new Date(item.start).toLocaleDateString(locale, { weekday: 'short' }) }),
          h('span', { class: 'epg-title', text: formatDate(item.start, locale) }),
          icon('chevronRight', 'epg-day-open'),
        );
      }
      const p = item.p;
      return h(
        'div',
        { class: `epg-row${p.start <= at && p.stop > at ? ' now' : ''}${p.stop <= at ? ' past' : ''}` },
        h('span', { class: 'epg-time', text: day !== null ? formatClockTime(new Date(p.start), 'auto', locale) : programmeTime(p.start, at, locale) }),
        h('span', { class: 'epg-title', text: p.title }),
        scheduledIds.has(scheduleId(programmeItem(p))) ? icon('scheduled', 'epg-scheduled') : null,
      );
    });
    nodes.forEach((node) => host.appendChild(node));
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
    const landOn = page.landOn();
    if (landOn !== null) zone.index = offset + landingIndex(programmes, landOn);
    else zone.index = day !== null ? 0 : offset + landingIndex(programmes, at);
    next.push({ id: 'detailEpg', zone });
  }

  async function programmeActions(p) {
    // A programme on now: OK plays the channel, as the play button does.
    const at = Date.now();
    if (p.start <= at && p.stop > at) {
      page.play({ restart: true });
      return;
    }
    const entry = page.entry();
    // A past programme: from the provider's archive (catch-up), when it keeps it.
    if (p.stop <= at) {
      const id = archiveStreamId(entry, page.selectedMember(), p.start, at);
      if (!id) {
        ctx.notices.info(t('detail.catchupMissing'), { key: 'catchup' });
        return;
      }
      ctx.router.push('player', {
        type: 'live',
        catchup: { start: p.start, stop: p.stop, channel: page.title() },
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
    if (!value || page.isDestroyed()) return;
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
    if (!page.isDestroyed()) page.build(); // the icon appears / goes, the focus stays on the programme
  }

  return {
    load,
    render,
    /** Back on a day's programmes: the schedule again (true); false when the schedule shows no day. */
    onBack() {
      if (day === null) return false;
      closeDay();
      return true;
    },
    /** The day shown (saved with the page's state). */
    day: () => day,
    /** The day shown when the page comes back. */
    restoreDay(value) {
      if (!value || value === day) return;
      day = value;
      if (list.length) page.build();
    },
  };
}
