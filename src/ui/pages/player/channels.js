import { pageEntries, getEntry, liveSequence, neighborKey } from '../../../services/catalogQuery.js';
import { streamLabel, sourceNames } from '../../streamLabel.js';
import { t } from '../../../i18n/index.js';

const DAY_MS = 24 * 3600 * 1000;

/**
 * The versions of a group that can be chosen: all of them live; for a past programme started at `catchupStart`, those whose provider
 * keeps it.
 */
export function versionsOf(entry, catchupStart = null, now = Date.now()) {
  if (!entry || !entry.isGroup) return [];
  const members = entry.members || [];
  if (catchupStart === null) return members;
  return members.filter((m) => m.archive > 0 && now - catchupStart < m.archive * DAY_MS);
}

/**
 * Moving between live channels in the player (playerPage.js): previous / next over "show all", channel +/- in the category the player was
 * opened from, the versions of a group and the channels of a network. `player` gives what is needed of the player: liveEntry(), current()
 * (the stream playing), live() (the category and offset it was opened from, or null), isDestroyed(), switchTo(entry, memberId),
 * playVersion(id) (a past programme from another version).
 */
export function createChannelNavigator({ ctx, params, player }) {
  const isCatchup = Boolean(params.catchup);
  let sequence = null; // Promise of the keys of the previous / next channel walk (read once per player)

  /** The key `delta` channels away in "show all". */
  async function neighbor(delta) {
    const entry = player.liveEntry();
    if (!entry) return null;
    if (!sequence) sequence = ctx.active.get().then(({ db }) => liveSequence(db)).catch(() => []);
    return neighborKey(await sequence, entry.key, delta, entry.groupKey || null);
  }

  /** A kids profile never plays adult channels (no PIN can open them): they are skipped. */
  const blockedForKids = (entry) => Boolean(entry && ctx.profile && ctx.profile.kids && ctx.parental && ctx.parental.isAdult(entry));

  async function stepChannel(delta) {
    let key = await neighbor(delta);
    const { db } = await ctx.active.get();
    for (let hops = 0; key && hops < 50 && !player.isDestroyed(); hops += 1) {
      const entry = await getEntry(db, key).catch(() => null);
      if (entry && !blockedForKids(entry)) {
        player.switchTo(entry);
        return;
      }
      key = neighborKey(await sequence, key, delta, null);
    }
  }

  const versionChoices = () => versionsOf(player.liveEntry(), isCatchup ? params.catchup.start : null);

  /** "Versions": the streams of the group playing; the chosen one plays. */
  async function openVersions() {
    const choices = versionChoices();
    if (!choices.length) return;
    const names = sourceNames(await ctx.active.get().catch(() => null)); // the provider of each version, with several active
    const options = choices.map((m) => ({ label: streamLabel(m, names), value: m.id }));
    const value = await ctx.dialogs.choose({ title: t('player.versions'), options, selected: player.current().id });
    if (value === null || player.isDestroyed() || value === player.current().id) return;
    if (isCatchup) player.playVersion(value); // the same past programme from the version chosen
    else player.switchTo(player.liveEntry(), value);
  }

  /** The channels of the network of the one playing (dialog titled with the network's name); the chosen one plays. */
  async function openNetwork() {
    const liveEntry = player.liveEntry();
    if (!liveEntry || !liveEntry.networkKey) return;
    const { db } = await ctx.active.get();
    const network = await getEntry(db, liveEntry.networkKey).catch(() => null);
    if (!network || player.isDestroyed()) return;
    const members = (await Promise.all((network.memberKeys || []).map((key) => getEntry(db, key).catch(() => null)))).filter(Boolean);
    const playing = members.find((m) => m.key === liveEntry.key || m.key === liveEntry.groupKey);
    const value = await ctx.dialogs.choose({ title: network.name, options: members.map((m) => ({ label: m.name, value: m.key })), selected: playing ? playing.key : null });
    if (value === null || player.isDestroyed() || (playing && value === playing.key)) return;
    const entry = members.find((m) => m.key === value);
    if (entry) player.switchTo(entry);
  }

  /** Channel +/-: in the category the player was opened from, otherwise over "show all" like previous / next. */
  async function changeChannel(delta) {
    const live = player.live();
    if (!live) {
      await stepChannel(delta);
      return;
    }
    const { db } = await ctx.active.get();
    const page = await pageEntries(db, { type: 'live', categoryId: live.categoryId, offset: Math.max(0, live.offset + delta), limit: 1 });
    const entry = page.entries[0];
    if (!entry || player.isDestroyed()) return;
    live.offset = Math.max(0, live.offset + delta);
    if (blockedForKids(entry)) {
      changeChannel(delta); // the next one
      return;
    }
    player.switchTo(entry);
  }

  return { neighbor, stepChannel, versionChoices, openVersions, openNetwork, changeChannel };
}
