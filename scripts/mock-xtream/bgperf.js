#!/usr/bin/env node
/*
 * Background work and the answer to the keys, on a TV-like browser (development only): the first start of a large provider (catalog,
 * guide, title details, genre / people search, search index) while a "user" presses a key every 600 ms on Home. The page's main thread is
 * slowed down (--cpu); pin the browser to one or two cores with taskset, as a TV shares a few slow cores between the page and its workers.
 * Prints a timeline (per 10 s: key latency, long tasks, the provider requests), the details asked more than once and the main thread's
 * hottest functions (CPU profile, mapped to the sources when the build has source maps). --trace-at N --trace-s S: a Chrome trace of S
 * seconds after N seconds, summed per thread and event (trace.json next to the report).
 *
 *   npx webpack --mode production --devtool source-map --output-path /tmp/perfdist
 *   taskset -c 0 npm run perf:bg -- --dist /tmp/perfdist [--cpu 4] [--seconds 300] [--movies 20000] [--out report.json]
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i < 0 ? fallback : argv[i + 1];
};
const DIST = path.resolve(opt('dist', path.join(ROOT, 'dist')));
const CPU = Number(opt('cpu', 4));
const SECONDS = Number(opt('seconds', 240));
const PORT = Number(opt('port', 8160));
const OUT = opt('out', null);
const BASE = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (n) => Math.round(n * 10) / 10;

const INSTRUMENT = () => {
  window.__perf = { longTasks: [], keys: [] };
  try {
    new PerformanceObserver((list) => list.getEntries().forEach((e) => window.__perf.longTasks.push({ start: e.startTime, ms: e.duration }))).observe({ entryTypes: ['longtask'] });
  } catch {
    /* none */
  }
  window.addEventListener(
    'keydown',
    () => {
      const t0 = performance.now();
      requestAnimationFrame(() => setTimeout(() => window.__perf.keys.push({ at: t0, ms: performance.now() - t0 }), 0));
    },
    true,
  );
};

function classify(url) {
  const u = new URL(url);
  if (u.pathname.endsWith('xmltv.php')) return 'epg';
  if (u.pathname.endsWith('player_api.php')) return `api:${u.searchParams.get('action') || 'login'}`;
  if (/\.(jpg|png|webp|svg)$/.test(u.pathname) || u.pathname.startsWith('/img')) return 'image';
  return null;
}

function stats(values) {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, p50: round(q(0.5)), p95: round(q(0.95)), max: round(s[s.length - 1]) };
}

async function mapProfile(profile, distDir) {
  const { SourceMapConsumer } = require(path.join(ROOT, 'node_modules/source-map'));
  const consumers = new Map();
  const consumerFor = async (url) => {
    const m = /\/js\/([^/?#]+\.js)/.exec(url);
    if (!m) return null;
    if (consumers.has(m[1])) return consumers.get(m[1]);
    const mapFile = path.join(distDir, 'js', `${m[1]}.map`);
    const c = fs.existsSync(mapFile) ? await new SourceMapConsumer(JSON.parse(fs.readFileSync(mapFile, 'utf8'))) : null;
    consumers.set(m[1], c);
    return c;
  };
  // Self time per node from the samples.
  const dt = new Map();
  profile.samples.forEach((id, i) => dt.set(id, (dt.get(id) || 0) + (profile.timeDeltas[i] || 0) / 1000));
  const byFn = new Map();
  for (const node of profile.nodes) {
    const ms = dt.get(node.id) || 0;
    if (!ms) continue;
    const cf = node.callFrame;
    let label = cf.functionName || '(anonymous)';
    let where = cf.url ? cf.url.replace(/^.*\/js\//, 'js/') : '';
    const c = cf.url ? await consumerFor(cf.url) : null;
    if (c && cf.lineNumber >= 0) {
      const pos = c.originalPositionFor({ line: cf.lineNumber + 1, column: cf.columnNumber });
      if (pos.source) {
        where = `${pos.source.replace(/^webpack:\/\/[^/]*\//, '').replace(/^\.\//, '')}:${pos.line}`;
        if (pos.name) label = pos.name;
      }
    }
    if (!cf.url) where = '';
    const key = `${label} @ ${where}`;
    byFn.set(key, (byFn.get(key) || 0) + ms);
  }
  const byFile = new Map();
  byFn.forEach((ms, key) => {
    const file = key.split(' @ ')[1].replace(/:\d+$/, '') || key.split(' @ ')[0];
    byFile.set(file, (byFile.get(file) || 0) + ms);
  });
  const top = (m, n) => Array.from(m).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => [k, Math.round(v)]);
  return { functions: top(byFn, 40), files: top(byFile, 25) };
}

async function main() {
  // --mock-cores 2,3: the mock panel on other cores than the browser (taskset), so that it does not take the TV's processor.
  const mockArgs = [path.join(ROOT, 'scripts/mock-xtream/server.js'), '--port', String(PORT), '--movies', opt('movies', '20000'), '--series', opt('series', '8000'), '--live', opt('live', '3000'), '--latency', opt('latency', '100'), '--img-latency', '20', '--dist', DIST, '--epg-per-channel', '1', '--epg-days', '2'];
  const cores = opt('mock-cores', '');
  const mock = cores ? spawn('taskset', ['-c', cores, process.execPath].concat(mockArgs), { stdio: ['ignore', 'ignore', 'inherit'] }) : spawn(process.execPath, mockArgs, { stdio: ['ignore', 'ignore', 'inherit'] });
  await sleep(5000);
  const browser = await chromium.launch({ args: ['--enable-precise-memory-info'] });
  const report = { cpu: CPU, seconds: SECONDS };
  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'en-US' });
    await context.addInitScript(INSTRUMENT);
    await context.route(/github\.io|themoviedb\.org|api\.github\.com|trakt\.tv|opensubtitles/, (route) => route.abort());
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    const t0 = Date.now();
    const requests = [];
    const ids = new Map();
    const track = (url) => {
      const kind = classify(url);
      if (!kind) return;
      requests.push({ at: Date.now() - t0, kind });
      const u = new URL(url);
      const id = u.searchParams.get('vod_id') || u.searchParams.get('series_id');
      if (id) ids.set(`${kind}:${id}`, (ids.get(`${kind}:${id}`) || 0) + 1);
    };
    page.on('request', (r) => track(r.url()));
    report.ids = ids;
    // Workers' requests too.
    page.on('worker', () => (report.workers = (report.workers || 0) + 1));
    const key = async (k, n = 1, gap = 150) => {
      for (let i = 0; i < n; i += 1) {
        await page.keyboard.press(k);
        await sleep(gap);
      }
    };
    await page.goto(`${BASE}/`);
    for (let i = 0; i < 2; i += 1) {
      const pin = await page.waitForFunction(() => /PIN/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => null);
      if (!pin) break;
      await page.keyboard.type('1234', { delay: 80 });
      await sleep(900);
    }
    await key('Enter', 1, 600);
    const inputs = page.locator('input');
    await inputs.nth(0).fill('Perf');
    await inputs.nth(1).fill(BASE);
    await inputs.nth(2).fill('test');
    await inputs.nth(3).fill('test');
    await inputs.nth(3).press('Enter');
    await key('ArrowDown', 1, 200);
    await key('Enter', 1, 0);
    await page.waitForFunction(() => !document.querySelector('.setup-step'), null, { timeout: 120000 });
    const setupAt = Date.now() - t0;
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
    await cdp.send('Profiler.start');
    await cdp.send('Performance.enable');
    const pageT0 = await page.evaluate(() => performance.now());
    // The user: Right ×6, Left ×6 on Home (or wherever the focus is), one key every 600 ms, for SECONDS.
    const end = Date.now() + SECONDS * 1000;
    let n = 0;
    const samples = [];
    const TRACE_AT = Number(opt('trace-at', 0)) * 1000;
    const TRACE_S = Number(opt('trace-s', 15));
    let tracing = null;
    const traceEvents = [];
    while (Date.now() < end) {
      if (TRACE_AT && !tracing && Date.now() - t0 - setupAt >= TRACE_AT) {
        cdp.on('Tracing.dataCollected', (e) => traceEvents.push(...e.value));
        tracing = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
        await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,v8.execute,blink,blink.user_timing,IndexedDB,loading', transferMode: 'ReportEvents' });
        setTimeout(() => cdp.send('Tracing.end').catch(() => undefined), TRACE_S * 1000);
      }
      await page.keyboard.press(n % 12 < 6 ? 'ArrowRight' : 'ArrowLeft');
      n += 1;
      await sleep(600);
      if (n % 17 === 0) {
        const m = await page.evaluate(() => ({ heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, cards: document.querySelectorAll('.card').length }));
        samples.push({ at: Date.now() - t0, ...m });
      }
    }
    if (tracing) {
      await tracing;
      // Main thread of the page: top-level task time by event name.
      const threads = {};
      traceEvents.filter((e) => e.ph === 'M' && e.name === 'thread_name').forEach((e) => (threads[`${e.pid}:${e.tid}`] = e.args.name));
      const byThread = {};
      traceEvents.filter((e) => e.ph === 'X' && e.dur).forEach((e) => {
        const th = threads[`${e.pid}:${e.tid}`] || 'other';
        if (!/CrRendererMain|DedicatedWorker/.test(th)) return;
        const k = `${th.replace(/thread.*/, '')}|${e.name}`;
        byThread[k] = (byThread[k] || 0) + e.dur / 1000;
      });
      report.trace = Object.entries(byThread).sort((a, b) => b[1] - a[1]).slice(0, 45).map(([k, v]) => [k, Math.round(v)]);
      fs.writeFileSync(path.join(OUT ? path.dirname(path.resolve(OUT)) : process.cwd(), 'trace.json'), JSON.stringify(traceEvents));
    }
    const { profile } = await cdp.send('Profiler.stop');
    const data = await page.evaluate(() => window.__perf);
    const { metrics } = await cdp.send('Performance.getMetrics');
    const mm = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
    // Timeline per 10 s (page time → wall time since start).
    const pageToWall = (ms) => setupAt + (ms - pageT0);
    const buckets = [];
    const span = SECONDS * 1000;
    for (let from = 0; from < span; from += 10000) {
      const lo = setupAt + from;
      const hi = lo + 10000;
      const keys = data.keys.filter((k) => pageToWall(k.at) >= lo && pageToWall(k.at) < hi).map((k) => k.ms);
      const lts = data.longTasks.filter((l) => pageToWall(l.start) >= lo && pageToWall(l.start) < hi);
      const reqs = requests.filter((r) => r.at >= lo && r.at < hi);
      const kinds = {};
      reqs.forEach((r) => (kinds[r.kind] = (kinds[r.kind] || 0) + 1));
      buckets.push({
        t: `${Math.round(from / 1000)}-${Math.round((from + 10000) / 1000)}s`,
        keys: stats(keys),
        longTasks: lts.length,
        blockedMs: Math.round(lts.reduce((s, l) => s + Math.max(0, l.ms - 50), 0)),
        longestMs: Math.round(lts.reduce((s, l) => Math.max(s, l.ms), 0)),
        requests: kinds,
      });
    }
    report.setupS = round(setupAt / 1000);
    const per = {};
    ids.forEach((n, k) => {
      const kind = k.replace(/:\d+$/, '');
      per[kind] = per[kind] || { unique: 0, total: 0, asked2: 0, asked3: 0 };
      per[kind].unique += 1;
      per[kind].total += n;
      if (n >= 2) per[kind].asked2 += 1;
      if (n >= 3) per[kind].asked3 += 1;
    });
    report.ids = per;
    report.keysAll = stats(data.keys.map((k) => k.ms));
    report.longTasksAll = { n: data.longTasks.length, blockedMs: Math.round(data.longTasks.reduce((s, l) => s + Math.max(0, l.ms - 50), 0)), longestMs: Math.round(data.longTasks.reduce((s, l) => Math.max(s, l.ms), 0)) };
    report.mainThread = { taskS: round(mm.TaskDuration), scriptS: round(mm.ScriptDuration), layoutS: round(mm.LayoutDuration), styleS: round(mm.RecalcStyleDuration) };
    report.timeline = buckets;
    report.memory = samples;
    report.profile = await mapProfile(profile, DIST);
    const longest = data.longTasks.slice().sort((a, b) => b.ms - a.ms).slice(0, 15).map((l) => ({ atS: round(pageToWall(l.start) / 1000), ms: Math.round(l.ms) }));
    report.longest = longest;
  } finally {
    await browser.close();
    mock.kill();
  }
  const text = JSON.stringify(report, null, 1);
  if (OUT) fs.writeFileSync(OUT, text);
  console.log(text.slice(0, 200000));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
