const fs = require('fs');
const path = require('path');
const { tizenConfig } = require('../../../platforms/tizen/build.js');

const xml = fs.readFileSync(path.join(__dirname, '../../../platforms/tizen/config.xml'), 'utf8');

test('the store widget has no <tizen:service> (partners only) nor its iframe origin; the _youtube widget keeps them', () => {
  const store = tizenConfig(xml, { version: '1.4.0', youtube: false });
  expect(store).toContain('version="1.4.0"');
  expect(store).not.toMatch(/tizen:service/);
  expect(store).not.toContain('localhost:8125');
  expect(store).toContain('<tizen:content-security-policy>'); // the rest is untouched
  const youtube = tizenConfig(xml, { version: '1.4.0', youtube: true });
  expect(youtube).toMatch(/<tizen:service id="XtrmIptv01.ytresolver"/);
  expect(youtube).toContain('frame-src * http://localhost:8125');
});

test('only the _autoupdate widgets may use the files (the updates kept on the TV)', () => {
  const store = tizenConfig(xml, { version: '1.4.0', youtube: false, autoupdate: false });
  expect(store).not.toContain('filesystem');
  expect(store).toContain('privilege/network.public');
  const autoupdate = tizenConfig(xml, { version: '1.4.0', youtube: false, autoupdate: true });
  expect(autoupdate).toContain('privilege/filesystem.read');
  expect(autoupdate).toContain('privilege/filesystem.write');
});

test("the app never evaluates code: only the _youtube widget (YouTube's own player page) keeps 'unsafe-eval'", () => {
  const store = tizenConfig(xml, { version: '1.4.0', youtube: false });
  expect(store).not.toContain('unsafe-eval');
  expect(store).toMatch(/script-src \* 'unsafe-inline' blob: file:;/); // the loader is an inline script
  expect(tizenConfig(xml, { version: '1.4.0', youtube: true })).toContain("'unsafe-eval'");
});
