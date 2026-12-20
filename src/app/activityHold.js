/**
 * The background work (the guide download, the title details, the genre and people searches) makes way while the user moves around:
 * every key, wheel turn or pointer press holds it, and it goes on when the remote rests for `idleMs`. Held for long (minutes of browsing),
 * it is let go for `breakMs` every `maxHoldMs`, so that it still ends. `onChange(held)` at every change. On a TV the workers share the
 * few cores with the page: while they ran, the answer to a key took twice as long (up to a second when several ran together).
 */
export function createActivityHold({ target = document, onChange, idleMs = 1500, maxHoldMs = 10000, breakMs = 3000, now = Date.now }) {
  let held = false;
  let release = null;
  let heldSince = 0;
  let breakUntil = 0;
  const set = (value) => {
    if (value === held) return;
    held = value;
    onChange(held);
  };
  const activity = () => {
    const t = now();
    if (t < breakUntil) return;
    if (!heldSince) heldSince = t;
    if (t - heldSince > maxHoldMs) {
      heldSince = 0;
      breakUntil = t + breakMs;
      clearTimeout(release);
      set(false);
      return;
    }
    set(true);
    clearTimeout(release);
    release = setTimeout(() => {
      heldSince = 0;
      set(false);
    }, idleMs);
  };
  target.addEventListener('keydown', activity, true);
  target.addEventListener('wheel', activity, { capture: true, passive: true });
  target.addEventListener('pointerdown', activity, true);
  return {
    isHeld: () => held,
    stop() {
      clearTimeout(release);
      target.removeEventListener('keydown', activity, true);
      target.removeEventListener('wheel', activity, true);
      target.removeEventListener('pointerdown', activity, true);
      set(false);
    },
  };
}
