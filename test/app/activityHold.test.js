import { createActivityHold } from '../../src/app/activityHold.js';

test('held while keys come, let go when the remote rests; a long stretch of keys gets a break so the work still ends', () => {
  jest.useFakeTimers();
  let clock = 0;
  const changes = [];
  const target = document.createElement('div');
  const hold = createActivityHold({ target, onChange: (held) => changes.push(held), idleMs: 1500, maxHoldMs: 10000, breakMs: 3000, now: () => clock });
  const press = (ms) => {
    clock += ms;
    jest.advanceTimersByTime(ms);
    target.dispatchEvent(new KeyboardEvent('keydown'));
  };
  press(0);
  expect(hold.isHeld()).toBe(true);
  press(500);
  press(500);
  expect(changes).toEqual([true]); // one change, not one per key
  clock += 1500;
  jest.advanceTimersByTime(1500);
  expect(hold.isHeld()).toBe(false);
  // Keys for longer than maxHoldMs: let go for the break, then held again.
  for (let i = 0; i < 25; i += 1) press(500);
  expect(changes).toContain(false);
  const breakAt = changes.length;
  press(500);
  expect(changes.length).toBe(breakAt); // still on the break
  for (let i = 0; i < 6; i += 1) press(500);
  expect(hold.isHeld()).toBe(true);
  hold.stop();
  expect(hold.isHeld()).toBe(false);
  jest.useRealTimers();
});
