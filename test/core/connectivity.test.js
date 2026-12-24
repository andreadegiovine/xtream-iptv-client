import { watchConnectivity, createProbe } from '../../src/core/connectivity.js';

/** A window whose `onLine` and events the test drives. */
function fakeWindow(onLine) {
  const listeners = {};
  const target = (name) => ({
    addEventListener: (event, fn) => { listeners[name + event] = fn; },
    removeEventListener: (event) => { delete listeners[name + event]; },
  });
  return { win: { navigator: { onLine }, ...target(''), document: { hidden: false, ...target('doc:') } }, listeners };
}
const settle = () => jest.advanceTimersByTimeAsync(0);

describe('watchConnectivity', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('tells the changes once each, and stops', async () => {
    const { win, listeners } = fakeWindow(false);
    const seen = [];
    const stop = watchConnectivity({ win, onChange: (online) => seen.push(online) });
    await settle();
    listeners.online();
    listeners.online();
    listeners.offline();
    await settle();
    expect(seen).toEqual([false, true, false]);
    stop();
    expect(listeners).toEqual({});
    await jest.advanceTimersByTimeAsync(60000);
    expect(seen).toHaveLength(3);
  });

  test('back online without the browser saying so (Fire TV): the request that answers tells it', async () => {
    const { win, listeners } = fakeWindow(true);
    const seen = [];
    let network = false;
    const probe = jest.fn(() => Promise.resolve(network));
    watchConnectivity({ win, onChange: (online) => seen.push(online), probe, retryMs: 5000 });
    win.navigator.onLine = false;
    listeners.offline();
    await settle();
    expect(seen).toEqual([false]);
    await jest.advanceTimersByTimeAsync(10000);
    expect(seen).toEqual([false]);
    network = true; // no `online` event, onLine still false
    await jest.advanceTimersByTimeAsync(5000);
    expect(seen).toEqual([false, true]);
    const asked = probe.mock.calls.length;
    await jest.advanceTimersByTimeAsync(60000);
    expect(probe).toHaveBeenCalledTimes(asked); // no more requests once online
  });

  test('onLine true again without an event is enough', async () => {
    const { win, listeners } = fakeWindow(true);
    const seen = [];
    watchConnectivity({ win, onChange: (online) => seen.push(online), retryMs: 5000 });
    win.navigator.onLine = false;
    listeners.offline();
    await settle();
    win.navigator.onLine = true;
    await jest.advanceTimersByTimeAsync(5000);
    expect(seen).toEqual([false, true]);
  });

  test('a browser that says offline while requests answer: nothing is told', async () => {
    const { win } = fakeWindow(false);
    const seen = [];
    watchConnectivity({ win, onChange: (online) => seen.push(online), probe: () => Promise.resolve(true) });
    await jest.advanceTimersByTimeAsync(20000);
    expect(seen).toEqual([]);
  });

  test('back on screen it checks at once; an `online` event makes a slow answer void', async () => {
    const { win, listeners } = fakeWindow(false);
    const seen = [];
    const answers = [];
    watchConnectivity({ win, onChange: (online) => seen.push(online), probe: () => new Promise((resolve) => answers.push(resolve)), retryMs: 5000 });
    await settle();
    answers[0](false);
    await settle();
    listeners['doc:visibilitychange']();
    await settle();
    expect(answers).toHaveLength(2);
    listeners.online();
    answers[1](false);
    await settle();
    expect(seen).toEqual([false, true]);
  });
});

describe('createProbe', () => {
  test('any answer is a connection; an error or no answer in time is not', async () => {
    const fetchImpl = jest.fn(() => Promise.resolve({ ok: false, status: 0 }));
    expect(await createProbe({ url: 'https://host/x', fetchImpl })()).toBe(true);
    expect(fetchImpl.mock.calls[0][1]).toEqual({ cache: 'no-store', mode: 'no-cors' });
    expect(await createProbe({ url: 'https://host/x', fetchImpl: () => Promise.reject(new Error('down')) })()).toBe(false);
    expect(await createProbe({ url: 'https://host/x', fetchImpl: () => new Promise(() => undefined), timeoutMs: 5 })()).toBe(false);
  });
});
