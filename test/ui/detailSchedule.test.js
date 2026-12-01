import { createDetailSchedule, scheduleItems, programmeTime, archiveStreamId, dayKey } from '../../src/ui/pages/detail/schedule.js';

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const at = new Date(2026, 10, 12, 21, 30).getTime();
const prog = (startH, stopH, title) => ({ start: at + startH * HOUR, stop: at + stopH * HOUR, title });
const list = [prog(-49, -48, 'Two days ago'), prog(-26, -25, 'Yesterday A'), prog(-25, -24, 'Yesterday B'), prog(-1, 0, 'Just ended'), prog(0, 1, 'On now'), prog(1, 2, 'Next')];

test('schedule rows: one per past day, then the programme on and the next; a day shows its programmes', () => {
  const rows = scheduleItems(list, null, at + 1);
  expect(rows.filter((r) => r.day).map((r) => r.day)).toEqual([dayKey(list[0].start), dayKey(list[1].start), dayKey(list[3].start)]);
  expect(rows.filter((r) => r.p).map((r) => r.p.title)).toEqual(['On now', 'Next']);
  expect(scheduleItems(list, dayKey(list[1].start), at + 1).map((r) => r.p.title)).toEqual(['Yesterday A', 'Yesterday B']);
});

test('programme time: the clock today, the weekday before it otherwise', () => {
  expect(programmeTime(at + HOUR, at, 'en-US')).not.toMatch(/^[A-Z][a-z]{2} /);
  expect(programmeTime(at - DAY, at, 'en-US')).toMatch(/^[A-Z][a-z]{2} /);
});

test('catch-up stream: the version chosen first, then any version that keeps the programme, then the channel itself', () => {
  const start = at - 2 * DAY;
  const group = { members: [{ id: 1, archive: 1 }, { id: 2, archive: 3 }, { id: 3, archive: 7 }] };
  expect(archiveStreamId(group, { id: 3, archive: 7 }, start, at)).toBe(3);
  expect(archiveStreamId(group, { id: 1, archive: 1 }, start, at)).toBe(2);
  expect(archiveStreamId(group, null, at - 10 * DAY, at)).toBeNull();
  expect(archiveStreamId({ archive: 3, defaultId: 9 }, null, start, at)).toBe(9);
  expect(archiveStreamId({ archive: 0, defaultId: 9 }, null, start, at)).toBeNull();
});

function setup({ entry = { key: 'live:1', name: 'One', epgChannelId: 'one', archive: 3, defaultId: 1 }, landOn = null } = {}) {
  const focused = [];
  const pushed = [];
  const ctx = {
    epg: { around: jest.fn(async () => list) },
    schedules: { list: async () => [], add: jest.fn(async () => undefined), remove: jest.fn(async () => undefined) },
    focus: { focus: (id, index) => focused.push([id, index]) },
    router: { push: (name, p) => pushed.push([name, p]) },
    notices: { info: jest.fn(), success: jest.fn(), error: jest.fn() },
    dialogs: { choose: jest.fn(async () => 'add') },
  };
  const host = document.createElement('div');
  let rows = [];
  const page = {
    entry: () => entry,
    providerId: () => 'p1',
    selectedMember: () => null,
    title: () => entry.name,
    landOn: () => landOn,
    isDestroyed: () => false,
    build: () => {
      rows = [];
      schedule.render(rows);
    },
    play: jest.fn(),
  };
  const schedule = createDetailSchedule({ ctx, params: { section: 'live' }, host, page });
  return { ctx, host, schedule, page, rows: () => rows, focused, pushed };
}

test('the schedule on the page: days, a day opened and closed with Back, a past programme from the archive', async () => {
  jest.useFakeTimers({ now: at + 1 });
  const s = setup();
  await s.schedule.load();
  const zone = s.rows()[0].zone;
  const dayRows = s.host.querySelectorAll('.epg-day');
  expect(dayRows.length).toBe(3);
  expect(zone.index).toBe(3); // the programme on now, after the days
  zone.onActivate(1); // yesterday
  expect(s.schedule.day()).toBe(dayKey(list[1].start));
  expect(s.host.querySelectorAll('.epg-row').length).toBe(2);
  expect(s.schedule.onBack()).toBe(true);
  expect(s.schedule.day()).toBeNull();
  expect(s.focused[s.focused.length - 1]).toEqual(['detailEpg', 1]); // back on the day
  expect(s.schedule.onBack()).toBe(false);
  zone.onActivate(0);
  await s.rows()[0].zone.onActivate(0); // the programme of two days ago
  expect(s.pushed[0][0]).toBe('player');
  expect(s.pushed[0][1].catchup.start).toBe(list[0].start);
  // On now: the channel plays; a future programme: scheduled.
  s.schedule.onBack();
  const z = s.rows()[0].zone;
  await z.onActivate(3);
  expect(s.page.play).toHaveBeenCalledWith({ restart: true });
  await z.onActivate(4);
  expect(s.ctx.schedules.add).toHaveBeenCalled();
  jest.useRealTimers();
});

test('opened from the guide on a past programme: its day is shown', async () => {
  jest.useFakeTimers({ now: at + 1 });
  const s = setup({ landOn: list[2].start });
  await s.schedule.load();
  expect(s.schedule.day()).toBe(dayKey(list[2].start));
  s.schedule.restoreDay(null);
  expect(s.schedule.day()).toBe(dayKey(list[2].start));
  jest.useRealTimers();
});
