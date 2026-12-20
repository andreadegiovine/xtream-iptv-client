let observers;
beforeEach(() => {
  jest.resetModules();
  observers = [];
  global.IntersectionObserver = class {
    constructor(callback, options) {
      this.callback = callback;
      this.options = options;
      this.targets = new Set();
      observers.push(this);
    }
    observe(el) { this.targets.add(el); }
    unobserve(el) { this.targets.delete(el); }
    disconnect() { this.targets.clear(); }
  };
});
afterEach(() => { delete global.IntersectionObserver; });

const fire = (observer, target, isIntersecting) => observer.callback([{ target, isIntersecting }]);

test('images load near the screen, are dropped far from it (skeleton back) and load again on return', () => {
  const { lazySrc } = require('../../src/ui/lazyImage.js');
  const poster = document.createElement('div');
  poster.className = 'card-poster';
  const img = document.createElement('img');
  poster.appendChild(img);
  document.body.appendChild(poster);
  lazySrc(img, 'http://x/a.jpg');
  const [near, far] = observers;
  expect(near.options.rootMargin).toBe('600px'); // the load margin is unchanged
  expect(far.options.rootMargin).toBe('1800px');
  expect(img.decoding).toBe('async');
  expect(img.getAttribute('src')).toBeNull();
  fire(near, img, true);
  expect(img.getAttribute('src')).toBe('http://x/a.jpg');
  fire(far, img, false); // scrolled far away
  expect(img.getAttribute('src')).toBeNull();
  expect(poster.classList.contains('loading')).toBe(true);
  fire(near, img, true); // back near
  expect(img.getAttribute('src')).toBe('http://x/a.jpg');
  poster.remove();
});

test('the margins count from the scroll container (page / carousel track), not from the screen', () => {
  const { lazySrc } = require('../../src/ui/lazyImage.js');
  const page = document.createElement('div');
  page.className = 'page';
  const track = document.createElement('div');
  track.className = 'carousel-track';
  const gridImg = document.createElement('img');
  const trackImg = document.createElement('img');
  const inPage = document.createElement('div');
  inPage.appendChild(gridImg);
  page.append(inPage);
  track.appendChild(trackImg);
  page.appendChild(track);
  document.body.appendChild(page);
  lazySrc(gridImg, 'http://x/g.jpg');
  lazySrc(trackImg, 'http://x/t.jpg');
  const roots = observers.map((o) => o.options.root);
  expect(roots).toContain(page);
  expect(roots).toContain(track);
  expect(observers.every((o) => o.options.root !== null)).toBe(true);
  page.remove();
});

test('a picture that is not in the page yet is watched one frame later, once it is', () => {
  const { lazySrc } = require('../../src/ui/lazyImage.js');
  const frames = [];
  global.requestAnimationFrame = (fn) => frames.push(fn);
  const page = document.createElement('div');
  page.className = 'page';
  const img = document.createElement('img');
  lazySrc(img, 'http://x/c.jpg');
  expect(observers).toHaveLength(0);
  page.appendChild(img);
  document.body.appendChild(page);
  frames.shift()();
  expect(observers).toHaveLength(2);
  expect(observers[0].options.root).toBe(page);
  page.remove();
  delete global.requestAnimationFrame;
});

test('without IntersectionObserver the picture is set at once', () => {
  delete global.IntersectionObserver;
  const { lazySrc } = require('../../src/ui/lazyImage.js');
  const img = document.createElement('img');
  lazySrc(img, 'http://x/b.jpg');
  expect(img.getAttribute('src')).toBe('http://x/b.jpg');
});

test('a page that goes lets its pictures go: no longer watched, observers of its scroll containers disconnected, addresses removed', () => {
  const { lazySrc, clearNode, dropNode } = require('../../src/ui/lazyImage.js');
  const host = document.createElement('div');
  const page = document.createElement('section');
  page.className = 'page';
  const track = document.createElement('div');
  track.className = 'carousel-track';
  const imgs = [0, 1, 2].map(() => document.createElement('img'));
  imgs.forEach((img) => track.appendChild(img));
  page.appendChild(track);
  host.appendChild(page);
  document.body.appendChild(host);
  imgs.forEach((img, i) => lazySrc(img, `http://x/${i}.jpg`));
  const [near] = observers;
  imgs.forEach((img) => near.callback([{ target: img, isIntersecting: true }]));
  expect(imgs.every((img) => img.getAttribute('src'))).toBe(true);
  expect(near.targets.size).toBe(3);
  clearNode(host);
  expect(host.childNodes.length).toBe(0);
  expect(imgs.every((img) => img.getAttribute('src') === null)).toBe(true);
  expect(near.targets.size).toBe(0);
  // dropNode: one node out of the page, with the same release.
  const card = document.createElement('div');
  const img = document.createElement('img');
  card.appendChild(img);
  document.body.appendChild(card);
  lazySrc(img, 'http://x/9.jpg');
  observers[observers.length - 2].callback([{ target: img, isIntersecting: true }]);
  dropNode(card);
  expect(card.parentNode).toBeNull();
  expect(img.getAttribute('src')).toBeNull();
});

test('the loading sweep moves only while the picture is fetched: a poster waiting far from the screen stays still', () => {
  const { lazySrc } = require('../../src/ui/lazyImage.js');
  const poster = document.createElement('div');
  poster.className = 'card-poster loading';
  const img = document.createElement('img');
  poster.appendChild(img);
  document.body.appendChild(poster);
  lazySrc(img, 'http://x/p.jpg');
  const [near, far] = observers;
  expect(poster.classList.contains('fetching')).toBe(false); // waiting: still
  near.callback([{ target: img, isIntersecting: true }]);
  expect(poster.classList.contains('fetching')).toBe(true); // asked: the sweep moves
  far.callback([{ target: img, isIntersecting: false }]);
  expect(poster.classList.contains('fetching')).toBe(false);
  expect(poster.classList.contains('loading')).toBe(true);
});
