import { h } from '../dom.js';
import { createHeading } from '../atoms/heading.js';
import { FocusZone } from '../focus/FocusManager.js';
import { ListModel } from '../focus/models.js';
import { ensureVisible, scrollHeld } from '../scroll.js';
import { createCard, createSkeletonCard } from './card.js';

/** Cards a row shows on a 1920 px screen, and how many more are kept ready past the right edge (the rest come while scrolling). */
export const VISIBLE_CARDS = 7;
export const AHEAD_CARDS = 5;
/** Placeholders after the last card while more are being read: the focused card can stay in the middle meanwhile. */
const SKELETON_CARDS = Math.ceil(VISIBLE_CARDS / 2);

/**
 * Horizontal row of cards with its own focus zone.
 * items: [{ entry, type, meta? }]; onOpen(item) is called on OK. `startIndex`: the card the focus lands on first; `revealTop`: focusing it scrolls the page to the top.
 * Every row is lazy: only the cards on screen plus AHEAD_CARDS exist; the next ones are made as the focus moves right. A long `items` list
 * is shown that way by itself; `more(offset, count)` (optional) reads the next items of a row whose list is not known yet (resolves with
 * [] at the end). `onAdded(items, cards)` is called with the cards added later (the first ones are returned in `cards`).
 * Moving right, the focus goes to the middle of the row and stays there while the row scrolls under it; near the end of what was read,
 * grey placeholder cards follow while the next cards are read (the focus stops on the last real card until they come); at the real end
 * the placeholders go and the focus moves on to the last cards.
 * `make(item)` → { el }: something else than a card (the genre chips of the search), `visible` of them on screen.
 */
export function createCarousel({ id, title, items: given, onOpen, className = '', revealTop = false, startIndex = 0, more: moreItems = null, onAdded = null, visible = VISIBLE_CARDS, make = null }) {
  const track = h('div', { class: 'carousel-track' });
  // A list given whole: the first cards now (at least up to the one the focus starts on), the others from the list while scrolling.
  const firstCount = startIndex + visible + AHEAD_CARDS;
  const items = moreItems ? given : given.slice(0, firstCount);
  const more = moreItems || (given.length > items.length ? (offset, count) => given.slice(offset, offset + count) : null);
  const cards = [];
  let skeletons = []; // placeholder cards after the last real one, while the next ones are read
  const add = (list) =>
    list.map((item) => {
      const card = make ? make(item) : createCard(item.entry, item.type, item.meta);
      track.insertBefore(card.el, skeletons.length ? skeletons[0] : null);
      cards.push(card);
      return card;
    });
  add(items);
  let ended = !more;
  let reading = null;
  const showSkeletons = () => {
    if (skeletons.length || ended || !moreItems) return;
    skeletons = Array.from({ length: SKELETON_CARDS }, () => createSkeletonCard());
    skeletons.forEach((node) => track.appendChild(node));
  };
  const hideSkeletons = () => {
    skeletons.forEach((node) => node.remove());
    skeletons = [];
  };
  /** Reads the next items until the row holds `want` cards (or it has no more). */
  function fill(want) {
    if (ended || reading || items.length >= want) return reading;
    const count = want - items.length;
    const take = (next) => {
      const list = next || [];
      if (list.length < count) ended = true;
      if (ended) hideSkeletons(); // the real end: the last cards can take the focus, the row stops at them
      if (!list.length) return;
      items.push(...list);
      const made = add(list);
      if (onAdded) onAdded(list, made);
    };
    // The rest of a list given whole is added at once (no waiting); a `more` reader may answer later.
    if (!moreItems) {
      take(more(items.length, count));
      return null;
    }
    reading = Promise.resolve(more(items.length, count))
      .then((next) => {
        reading = null;
        take(next);
        fill(want);
      })
      .catch(() => {
        reading = null;
        ended = true;
        hideSkeletons();
      });
    return reading;
  }
  const el = h('div', { class: `carousel${className ? ` ${className}` : ''}` }, title ? createHeading({ text: title, className: 'carousel-title' }) : null, track);

  const zone = new FocusZone({
    id,
    nodes: () => cards.map((card) => card.el),
    // The focus can move over the whole row: a card not made yet is made when the focus reaches it.
    model: new ListModel({ orientation: 'horizontal', getCount: () => (moreItems ? items.length : given.length) }),
    onFocus: (i) => {
      fill(i + visible + AHEAD_CARDS);
      if (i >= cards.length - SKELETON_CARDS) showSkeletons(); // close to the last card read: placeholders while the next come
      if (!cards[i]) return;
      const node = cards[i].el;
      node.classList.add('focused');
      // The focused card in the middle of the row (the first ones from the left edge, the last ones up to the right edge): the row
      // scrolls under a still focus. The pointer never moves the row under it.
      if (!scrollHeld()) track.scrollLeft = Math.max(0, node.offsetLeft + node.offsetWidth / 2 - track.clientWidth / 2);
      ensureVisible(el, { first: revealTop }); // the first row also brings the page heading back into view
    },
    onBlur: (i) => cards[i] && cards[i].el.classList.remove('focused'),
    onActivate: (i) => onOpen && onOpen((moreItems ? items : given)[i]),
  });
  zone.index = Math.max(0, Math.min(startIndex, (moreItems ? items : given).length - 1)); // where the focus lands when the row is reached
  // The row scrolled with the wheel or a finger (pointer mode): the next cards are made before its end is reached.
  track.addEventListener('scroll', () => {
    if (track.scrollLeft + track.clientWidth > track.scrollWidth - 600) fill(cards.length + visible);
  });
  // Dragged sideways with the mouse (button held) or a finger: the row follows the pointer. A drag is not a click: the card under it does
  // not open. Up / down stays the page's own scroll (touch-action: pan-y).
  let drag = null; // { id, x, from, moved }
  let dragged = false;
  track.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, from: track.scrollLeft, moved: false };
    dragged = false;
  });
  track.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x;
    if (!drag.moved) {
      if (Math.abs(dx) < 10) return;
      drag.moved = true;
      track.classList.add('dragging');
      if (track.setPointerCapture) {
        try {
          track.setPointerCapture(event.pointerId);
        } catch {
          /* the pointer is already gone */
        }
      }
    }
    event.preventDefault();
    track.scrollLeft = drag.from - dx;
  });
  const endDrag = (event) => {
    if (!drag || (event && event.pointerId !== drag.id)) return;
    dragged = drag.moved;
    drag = null;
    track.classList.remove('dragging');
  };
  track.addEventListener('pointerup', endDrag);
  track.addEventListener('pointercancel', endDrag);
  track.addEventListener(
    'click',
    (event) => {
      if (!dragged) return;
      dragged = false;
      event.preventDefault(); // the end of a drag: no card opens
      event.stopPropagation();
    },
    true,
  );
  track.addEventListener('dragstart', (event) => event.preventDefault()); // no ghost image of a poster while dragging
  fill(visible + AHEAD_CARDS);
  return { el, zone, cards, items, fill };
}
