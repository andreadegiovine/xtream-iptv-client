import { h } from '../dom.js';

/**
 * The QR code library is only needed on a few screens (Trakt, the licence, the logs): it comes in its own file, read the first time a
 * code is drawn (not with the rest of the app at every start).
 */
let qrModule = null;
const loadQr = () => qrModule || (qrModule = import(/* webpackChunkName: "qr" */ './qrSvg.js'));

/** Promise of the QR code of `text` (an inline SVG, see qrSvg.js), or null when it does not fit or cannot be drawn. */
export function createQr(text, options) {
  return loadQr()
    .then((m) => m.createQrSvg(text, options))
    .catch(() => {
      qrModule = null; // asked again next time
      return null;
    });
}

/** Puts the QR code of `text` into `box` once drawn (nothing when there is none); resolves with it. */
export function fillQr(box, text, options) {
  return createQr(text, options).then((svg) => {
    if (svg) box.appendChild(svg);
    return svg;
  });
}

/**
 * Body of a "enter this code on the website" dialog: QR code of the site (centred), its address, what is going
 * to happen (left aligned) and the code to type, large and centred.
 */
export function createCodePrompt({ url, description, code }) {
  const qrBox = h('div', { class: 'code-qr' });
  fillQr(qrBox, url).then((svg) => {
    if (!svg) qrBox.remove();
  });
  return h('div', { class: 'code-prompt' }, qrBox, h('p', { class: 'code-url', text: url }), h('p', { class: 'code-text', text: description }), h('p', { class: 'code-value', text: code }));
}
