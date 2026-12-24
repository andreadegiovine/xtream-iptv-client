import { decodeId } from '../services/catalogUnion.js';
import { makeSearchKey } from '../services/titleNormalizer.js';

/**
 * The name of one version of a title or channel: its own name when it has one (channels), otherwise its stream id with what the
 * provider's name says it is and the file type: "#1234 · FHD ITA · mkv". With several providers active (`names`: slot → name, more
 * than one) the provider it comes from ends it: "#1234 · FHD · mkv · Provider B".
 */
export function streamLabel(member, names = null) {
  const { slot, id } = decodeId(member.id);
  const base = member.name || [`#${id}`, member.tags && member.tags.length ? member.tags.join(' ') : '', member.ext || ''].filter(Boolean).join(' · ');
  const provider = names && names.size > 1 ? names.get(member.slot || slot) : '';
  return provider ? `${base} · ${provider}` : base;
}

/** slot → provider name of the active providers (`current` of ctx.active.get()). */
export const sourceNames = (current) => new Map(((current && current.sources) || []).map((s) => [s.slot, s.provider.name]));

/**
 * What a film or series with a single file is (4K, ITA...), for the line under its title ("2022 · 4K ITA"): '' with several versions (the
 * version list says it for each). Tags that `title`, the title on screen, already says are left out ("clean titles" off, or a word of the
 * title itself).
 */
export function entryTags(entry, title = entry && entry.name) {
  if (!entry || (entry.type !== 'movie' && entry.type !== 'series') || !entry.members || entry.members.length !== 1) return '';
  const words = ` ${makeSearchKey(title)} `;
  return (entry.members[0].tags || []).filter((tag) => !words.includes(` ${makeSearchKey(tag)} `)).join(' ');
}
