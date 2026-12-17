import { createQrSvg } from '../../src/ui/components/qrSvg.js';
import { createCodePrompt, createQr } from '../../src/ui/components/codePrompt.js';

const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

test('QR code: svg with a quiet zone and dark modules', () => {
  const svg = createQrSvg('https://trakt.tv/activate');
  expect(svg.getAttribute('viewBox')).toBe('0 0 29 29'); // 25 modules + 2 × 2
  expect(svg.querySelector('path').getAttribute('d').length).toBeGreaterThan(100);
});

test('the QR library is read when a code is drawn: the same svg; a text too long for a QR code gives none', async () => {
  const svg = await createQr('https://trakt.tv/activate');
  expect(svg.getAttribute('viewBox')).toBe('0 0 29 29');
  expect(await createQr('x'.repeat(5000), { correction: 'H' })).toBeNull();
});

test('prompt order: QR, address, description, code; the QR code arrives in its box', async () => {
  const el = createCodePrompt({ url: 'https://trakt.tv/activate', description: 'Enter the code', code: 'AB12CD34' });
  expect(Array.from(el.children).map((c) => c.className)).toEqual(['code-qr', 'code-url', 'code-text', 'code-value']);
  expect(el.querySelector('.code-value').textContent).toBe('AB12CD34');
  expect(el.querySelector('.code-url').textContent).toBe('https://trakt.tv/activate');
  await settle();
  expect(el.querySelector('.code-qr svg')).not.toBeNull();
});
