/**
 * Tooltips: the name of a button that shows only an icon (and the full title and times of a guide programme), shown after TIP_DELAY of
 * focus on it (or of the pointer resting on it). An element gets one with `setTip(el, text, dir)` (`data-tip`; `data-tip-dir` 'down',
 * otherwise above). A single floating box (body > .tooltip) shows it, so the containers that cut their content (overflow) never hide it,
 * and it stays on screen (moved in from the edges, flipped when there is no room on its side).
 *
 * Checked after every key, pointer move and click and every focus change (refreshTips, called by the focus manager); while an element
 * with a tooltip holds the focus, also every POLL_MS: the box goes as soon as the element loses the focus, leaves the page or is hidden
 * (the player controls fading out), and its text follows the element (play / pause). Nothing is checked while the focus is on an element
 * without a tooltip: the check reads the layout, and doing it four times a second all the time weighed on the TV.
 *
 * A card has one only when its title is cut (`setCutTip`): the title is measured once, when the focus has rested on the card for TIP_DELAY,
 * and the periodic check runs only while the box is shown: going through the cards measures nothing.
 */
export const TIP_DELAY = 2000;
const POLL_MS = 250;
const GAP = 12; // between the element and the box
const EDGE = 16; // the box never closer than this to the screen edges
const CUT = 'data-tip-cut'; // selector, inside the element, of the text that is the tooltip when it does not fit

/** Gives `el` a tooltip (`text` empty: none). `dir`: 'up' (default) or 'down'. Returns `el`. */
export function setTip(el, text, dir = 'up') {
  if (!el) return el;
  if (text) el.setAttribute('data-tip', text);
  else el.removeAttribute('data-tip');
  if (dir === 'down') el.setAttribute('data-tip-dir', 'down');
  else el.removeAttribute('data-tip-dir');
  return el;
}

/** Gives `el` a tooltip with the full text of its child `selector`, only when that text is cut (ellipsis). Returns `el`. */
export function setCutTip(el, selector) {
  el.setAttribute(CUT, selector);
  return el;
}

/** The text of an element's tooltip now ('' : none). */
function tipText(el) {
  const text = el.getAttribute('data-tip');
  if (text || !el.hasAttribute(CUT)) return text || '';
  const node = el.querySelector(el.getAttribute(CUT));
  return node && node.scrollWidth > node.clientWidth ? node.textContent : '';
}

/** Shown, and not faded out by an ancestor (the player controls): opacity under one half counts as hidden. */
export function isShown(el) {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return false;
  if (r.bottom < 0 || r.right < 0 || r.top > window.innerHeight || r.left > window.innerWidth) return false;
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const style = window.getComputedStyle(n);
    if (style.display === 'none' || style.visibility === 'hidden' || (style.opacity !== '' && Number(style.opacity) < 0.5)) return false;
  }
  return true;
}

/** Where the box goes: above (or below) the element, centred on it, kept inside the screen. */
export function placeTip(rect, box, dir, view) {
  let down = dir === 'down';
  if (!down && rect.top - GAP - box.height < EDGE) down = true;
  else if (down && rect.bottom + GAP + box.height > view.height - EDGE && rect.top - GAP - box.height >= EDGE) down = false;
  const top = down ? rect.bottom + GAP : rect.top - GAP - box.height;
  const centred = rect.left + rect.width / 2 - box.width / 2;
  const left = Math.max(EDGE, Math.min(centred, view.width - EDGE - box.width));
  return { top: Math.round(top), left: Math.round(left), down };
}

let state = null;

function pick() {
  // With the pointer, the element under it (the focus stays where the pointer last left it); with the keys, the focused one.
  if (document.body.classList.contains('pointer-mode')) return state.hovered && isShown(state.hovered) ? state.hovered : null;
  const list = document.querySelectorAll(`.focused[data-tip], .focused[${CUT}]`);
  if (list.length === 1 && list[0].hasAttribute(CUT)) return list[0]; // looked at when its time comes (check)
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (isShown(list[i])) return list[i];
  }
  return null;
}

function hide() {
  if (!state.shown) return;
  state.shown = false;
  state.box.classList.remove('shown');
}

function show(el, text) {
  const { box } = state;
  if (box.textContent !== text) box.textContent = text;
  const pos = placeTip(el.getBoundingClientRect(), { width: box.offsetWidth, height: box.offsetHeight }, el.getAttribute('data-tip-dir'), { width: window.innerWidth, height: window.innerHeight });
  box.style.top = `${pos.top}px`;
  box.style.left = `${pos.left}px`;
  box.classList.toggle('down', pos.down);
  if (!state.shown) {
    state.shown = true;
    box.classList.add('shown');
  }
}

/** The periodic check runs only while an element with a tooltip holds the focus (a card: only while its tooltip is shown). */
function follow() {
  const wanted = Boolean(state.el) && (state.shown || !state.el.hasAttribute(CUT));
  if (wanted && !state.poll) state.poll = setInterval(tick, POLL_MS);
  else if (!wanted && state.poll) {
    clearInterval(state.poll);
    state.poll = null;
  }
}

function tick() {
  if (!state) return;
  check();
  if (state) follow();
}

function check() {
  // Quick way out: no focused element with a tooltip (and no pointer over one): nothing to read.
  if (!state.el && !state.shown && !document.body.classList.contains('pointer-mode') && !document.querySelector(`.focused[data-tip], .focused[${CUT}]`)) return;
  const el = pick();
  if (el !== state.el) {
    state.el = el;
    state.since = Date.now();
    hide();
    clearTimeout(state.timer);
    if (el) state.timer = setTimeout(tick, TIP_DELAY);
    return;
  }
  if (!el || Date.now() - state.since < TIP_DELAY - 20) return; // nothing is shown yet
  const text = tipText(el);
  if (text && isShown(el)) show(el, text);
  else hide();
}

/** Looks again at once (the focus may have moved without a key: a page that took it). */
export function refreshTips() {
  if (state) setTimeout(tick, 0);
}

/** Starts the tooltips (once, at boot). Returns a function that stops them. */
export function startTooltips() {
  if (state) return () => {};
  const box = document.createElement('div');
  box.className = 'tooltip';
  box.setAttribute('aria-hidden', 'true');
  document.body.appendChild(box);
  state = { box, el: null, since: 0, shown: false, hovered: null, timer: null, poll: null };
  const soon = () => setTimeout(tick, 0);
  const over = (event) => {
    const target = event.target && event.target.closest ? event.target.closest(`[data-tip], [${CUT}]`) : null;
    if (target !== state.hovered) {
      state.hovered = target;
      soon();
    }
  };
  document.addEventListener('keydown', soon, true);
  document.addEventListener('keyup', soon, true);
  document.addEventListener('click', soon, true);
  document.addEventListener('mouseover', over, true);
  return () => {
    document.removeEventListener('keydown', soon, true);
    document.removeEventListener('keyup', soon, true);
    document.removeEventListener('click', soon, true);
    document.removeEventListener('mouseover', over, true);
    clearInterval(state.poll);
    clearTimeout(state.timer);
    box.remove();
    state = null;
  };
}
