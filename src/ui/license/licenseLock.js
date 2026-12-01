import { h } from '../dom.js';
import { t } from '../../i18n/index.js';
import { Action } from '../../core/input.js';
import { createButton } from '../atoms/button.js';
import { createQrSvg } from '../components/codePrompt.js';
import { clearNode } from '../lazyImage.js';

// While on screen the service is asked again, so the app unlocks by itself once the payment arrives: often while someone is there (the
// screen just shown, a key pressed: the QR code is being paid), seldom after (a TV left on the lock screen would ask for ever).
export const FAST_POLL_MS = 20000;
export const SLOW_POLL_MS = 5 * 60 * 1000;
export const FAST_WINDOW_MS = 10 * 60 * 1000;

/** The wait before the next check: `since` ms after the screen was shown or a key was last pressed. */
export const pollDelay = (since) => (since < FAST_WINDOW_MS ? FAST_POLL_MS : SLOW_POLL_MS);

/**
 * The screen of a trial build whose trial has ended (or that could never be checked): over everything, with the QR code of the payment
 * page of this device, its id, "Check again" and "Exit". Every key goes to it while it is shown.
 */
export function createLicenseLock({ licensing, exit, onUnlock = () => undefined, now = () => Date.now() }) {
  const title = h('h1', { class: 'license-lock-title' });
  const text = h('p', { class: 'license-lock-text' });
  const qrBox = h('div', { class: 'license-lock-qr' });
  const urlEl = h('p', { class: 'license-lock-url' });
  const idEl = h('p', { class: 'license-lock-id' });
  const checkButton = createButton({ label: t('license.checkAgain'), icon: 'refresh', variant: 'primary' });
  const exitButton = createButton({ label: t('license.exit'), icon: 'back' });
  const buttons = [checkButton, exitButton];
  const el = h('div', { class: 'license-lock', style: 'display:none' }, h('div', { class: 'license-lock-box' }, qrBox, h('div', { class: 'license-lock-body' }, title, text, idEl, urlEl, h('div', { class: 'license-lock-actions' }, buttons))));
  let shown = false;
  let focused = 0;
  let timer = null;
  let busy = false;
  let activeAt = 0; // when the screen was shown or a key was last pressed

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      recheck()
        .catch(() => undefined)
        .then(() => {
          if (shown) schedule();
        });
    }, pollDelay(now() - activeAt));
  }

  /** Someone is in front of the screen: back to frequent checks (one at once if they had slowed down). */
  function wake() {
    const slowed = now() - activeAt >= FAST_WINDOW_MS;
    activeAt = now();
    if (!shown) return;
    if (slowed) recheck().catch(() => undefined);
    schedule();
  }

  function paint() {
    buttons.forEach((b, i) => b.classList.toggle('focused', i === focused));
  }

  async function recheck() {
    if (busy) return;
    busy = true;
    checkButton.classList.add('busy');
    try {
      await licensing.check();
    } finally {
      busy = false;
      checkButton.classList.remove('busy');
    }
  }

  const run = (i) => (i === 0 ? recheck() : exit());
  buttons.forEach((b, i) =>
    b.addEventListener('click', (event) => {
      event.preventDefault();
      wake();
      focused = i;
      paint();
      run(i);
    }),
  );

  async function show(status) {
    const offline = Boolean(status.offline);
    title.textContent = t(offline ? 'license.offlineTitle' : 'license.expiredTitle');
    text.textContent = t(offline ? 'license.offlineText' : 'license.expiredText');
    idEl.textContent = `${t('license.deviceId')}: ${status.key}`;
    const url = await licensing.payUrl();
    clearNode(qrBox);
    const qr = offline ? null : createQrSvg(url);
    if (qr) qrBox.appendChild(qr);
    qrBox.style.display = qr ? '' : 'none';
    urlEl.textContent = offline ? '' : url;
    if (!shown) {
      shown = true;
      focused = 0;
      el.style.display = '';
      activeAt = now();
      schedule();
    }
    paint();
  }

  function hide() {
    if (!shown) return;
    shown = false;
    el.style.display = 'none';
    clearTimeout(timer);
    timer = null;
    onUnlock();
  }

  return {
    el,
    show,
    hide,
    isShown: () => shown,
    /** Every key while shown: left / right between the buttons, OK presses, Back exits the app. */
    handle(action) {
      wake();
      if (action === Action.LEFT || action === Action.UP) focused = 0;
      else if (action === Action.RIGHT || action === Action.DOWN) focused = 1;
      else if (action === Action.ENTER) run(focused);
      else if (action === Action.BACK) exit();
      paint();
      return true;
    },
  };
}
