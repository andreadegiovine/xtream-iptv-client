import { h } from '../dom.js';
import { createHeading } from '../atoms/heading.js';
import { createSkeletonLine } from '../atoms/skeleton.js';
import { createSkeletonCard } from './card.js';

/*
 * Placeholders of the page templates while their content is read: the same shapes as what comes (a carousel, a grid of cards, a list,
 * a table, the sidebar), pulsing. They go when the content is put in their place (the container is emptied) or removed by the page.
 */
const cards = (count) => Array.from({ length: count }, () => createSkeletonCard());

/** A carousel: its title (a line when not known yet) and cards. */
export function skeletonCarousel(title = '', count = 7) {
  return h('div', { class: 'search-skeleton skeleton-carousel' }, title ? createHeading({ text: title, className: 'carousel-title' }) : createSkeletonLine({ className: 'title' }), h('div', { class: 'skeleton-row' }, cards(count)));
}

/** Cards to put in a grid of cards (a browse grid: its own columns), until its cards come. */
export function skeletonGridCards(count = 12) {
  return cards(count);
}

/** The rows of a list (categories, settings lists). */
export function skeletonList(count = 6) {
  return h('div', { class: 'skeleton-list' }, Array.from({ length: count }, () => h('div', { class: 'list-row skeleton-list-row' }, createSkeletonLine({ className: 'label' }))));
}

/** A table of rows: a name and a value each (providers, settings panels). */
export function skeletonTable(count = 4) {
  return h('div', { class: 'panel skeleton-table' }, Array.from({ length: count }, () => h('div', { class: 'sync-row skeleton-table-row' }, createSkeletonLine({ className: 'name' }), createSkeletonLine({ className: 'value' }))));
}

/** The entries of a sidebar. */
export function skeletonSidebar(count = 6) {
  return Array.from({ length: count }, () => h('div', { class: 'browse-cat skeleton-cat' }, createSkeletonLine({ className: 'browse-cat-name' }), createSkeletonLine({ className: 'browse-cat-count' })));
}
