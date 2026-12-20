import { FocusManager, FocusZone } from '../../src/ui/focus/FocusManager.js';
import { ListModel } from '../../src/ui/focus/models.js';

/**
 * A page with a sticky sidebar (`.browse-cats`) and cards, scrolled down to the cards; the top bar outside the page. The rects follow
 * scrollTop as in a real page; the sidebar entries stay where they are (sticky).
 */
function setup() {
  const page = document.createElement('section');
  page.className = 'page browse';
  Object.defineProperty(page, 'clientHeight', { value: 900, configurable: true });
  Object.defineProperty(page, 'scrollHeight', { value: 20000, configurable: true });
  page.getBoundingClientRect = () => ({ top: 96, bottom: 1080, height: 984, left: 0, right: 1920 });
  const sidebar = document.createElement('div');
  sidebar.className = 'browse-cats';
  const entries = [0, 1, 2].map((i) => {
    const n = document.createElement('div');
    n.getBoundingClientRect = () => ({ top: 120 + i * 54, bottom: 170 + i * 54, left: 48, right: 388, height: 50, width: 340 });
    sidebar.appendChild(n);
    return n;
  });
  const grid = document.createElement('div');
  const cards = Array.from({ length: 60 }, (_, i) => {
    const n = document.createElement('div');
    const top = 219 + Math.floor(i / 6) * 330;
    n.getBoundingClientRect = () => ({ top: top - page.scrollTop, bottom: top + 300 - page.scrollTop, left: 436 + (i % 6) * 240, right: 656 + (i % 6) * 240, height: 300, width: 220 });
    grid.appendChild(n);
    return n;
  });
  page.append(sidebar, grid);
  document.body.appendChild(page);
  const bar = document.createElement('div');
  document.body.appendChild(bar);
  const focus = new FocusManager();
  const zone = (id, nodes) => new FocusZone({ id, nodes: () => nodes, model: new ListModel({ orientation: 'vertical', getCount: () => nodes.length }), onFocus: () => undefined, onBlur: () => undefined, onActivate: () => undefined });
  focus.register(zone('topbar', [bar]));
  focus.register(zone('sidebar', entries));
  focus.register(zone('grid', cards));
  focus.link('sidebar', 'up', 'topbar');
  focus.link('grid', 'left', 'sidebar');
  return { page, focus };
}

afterEach(() => {
  document.body.innerHTML = '';
});

test('scrolled down to the cards: the sidebar and the top bar take the focus without moving the cards', () => {
  const { page, focus } = setup();
  page.scrollTop = 2879;
  focus.focus('grid', 48);
  page.scrollTop = 2879;
  focus.focus('sidebar', 0); // Left from the cards
  expect(page.scrollTop).toBe(2879);
  focus.handle('up'); // Up from the first entry: straight to the top bar, the page stays where it is
  expect(focus.activeId).toBe('topbar');
  expect(page.scrollTop).toBe(2879);
});

test('outside a sidebar the page still goes back to its top before Up leaves it', () => {
  const { page, focus } = setup();
  focus.link('grid', 'up', 'topbar');
  page.scrollTop = 100;
  focus.focus('grid', 0);
  page.scrollTop = 100;
  focus.handle('up');
  expect(page.scrollTop).toBe(0);
  expect(focus.activeId).toBe('grid');
});
