# Testing with the Xtream mock and performance measurements

Development-only tools in `scripts/mock-xtream/` (they do not end up in the build): a fake Xtream panel with a large catalog and a script that uses the app in headless Chromium, with the keyboard only like on the TV, and measures the timings.

## Mock server

```
npm run build
npm run mock -- [--port 8090] [--movies 20000] [--series 8000] [--live 3000] [--latency 150] [--img-latency 40] [--kbps 0] [--dist dist]
```

- Account: user `test`, password `test`, URL `http://localhost:8090`.
- Same origin for the app (build in `dist`), API (`/player_api.php`, `/xmltv.php`), images (`/img/...svg`, cached by the browser) and a fake TMDB (`/tmdb/3/...`, `/tmdbimg/...`): no CORS problems.
- Deterministic catalog (same seed, same catalog): 15% of titles without a TMDB id, 30% without genres, 7% without a poster, 1% adult, channels with quality variants (HD, FHD, 4K...) and country for the grouping; 48-hour XMLTV EPG (one channel in 25 has only "EPG not available" programmes, which the app must treat as no guide).
- `--latency` is the delay of every API response, `--img-latency` that of images, `--kbps` limits the bandwidth (0 = no limit, gzip responses).
- `GET /__stats` gives the requests received by type, `POST /__stats` resets them.
- M3U / XMLTV provider: `GET /playlist.m3u` is the same live channels and the first 500 movies as an M3U playlist (Xtream-style stream
  paths, `url-tvg` pointing at `/epg.xml`, the same guide); `?guide=0` leaves `url-tvg` out. Add it with the "M3U / XMLTV" kind of provider.
- `--demo 1`: fictional English titles, genres, channel brands and guide programmes, drawn posters and logos (used by `npm run screenshots`).
- It also works with the development build (`/__proxy` and `/__media` are handled).

## Measurements

With the server running:

```
npm run perf -- [--url http://localhost:8090] [--tmdb] [--cpu 4] [--profile] [--out report.json] [--shots folder]
```

Path: first run (parental PIN, provider), full catalog sync, home, Movies / Series / Live cold, grid (30 × down), warm restart, search, detail page, Settings, 20 s of inactivity. For each step: time to the visible cards and their posters, main-thread long tasks (> 50 ms), JS heap, requests to the server.

- `--tmdb` sets a TMDB key (the fake TMDB answers) to measure those flows too.
- `--cpu 4` slows the CPU down 4 times (applies to the main thread, not to the workers): closer to a TV.
- `--profile` adds to each step the functions that kept the main thread busiest (better with a development build, readable names: `npx webpack --mode development --output-path /tmp/distdev` and `--dist /tmp/distdev` for the server).
- The numbers are from a PC: on the TV they must be multiplied (slower CPU and IndexedDB). They serve to compare before/after a change.

## Before / after comparison

```
npm run perf -- --out reference.json        # on the starting version
npm run perf -- --out new.json              # after the change (same options)
npm run perf:compare -- reference.json new.json [--threshold 25] [--min-ms 80]
```

For each step it compares the timings felt in the interface (cards, posters, search results, detail page, long tasks) and the sync durations: it marks `✗` what got worse by more than the threshold (25%) and by more than 80 ms, `✓` what improved. It exits with code 1 if something got worse: to be used before delivering a change. Two runs of the same version differ by a few tens of ms: to decide you need repeated differences, not a single value.

The last step of `perf.js` simulates a startup after 12 hours with the same catalog: the sync re-reads the lists and, with the differential sync, writes nothing (`changes: 0`).

## Focused bench (large guide, deep grid, start-up)

```
npm run build && npm run bench -- --out after.json [--dist dist] [--cpu 4] [--rows 150] [--shots dir]
npm run bench -- --start-only --update-delay 4000 --dist <an --env autoupdate build>
```

`scripts/mock-xtream/bench.js` starts the mock by itself (6,000 movies, 2,000 series, 3,000 channels, every channel with its own guide of
3 days: about 70,000 programmes), sets the provider up, asks for the guide from Settings, then with the CPU slowed down 4 times measures:
the warm start to the first cards of Home; the search opened (long tasks while the programme titles are read) and a programme title typed;
the Movies grid walked down `--rows` rows (time of every key press until the next frame, DOM size at the end); 30 s idle (main-thread
time). `--start-only --update-delay N` measures only the time to the first screen while version.json answers after N ms (the
"_autoupdate" builds check it). `--shots dir` saves a screenshot after every step, to check the walk.

## Background work and the answer to the keys (`npm run perf:bg`)

How much the background work (catalog, title details, genre and people search, search index, guide) slows the answer to the remote on a
TV-like browser: the page's main thread slowed down, the browser pinned to one core (a TV shares a few slow cores between the page and its
workers), a large provider (20,000 movies, 8,000 series, 3,000 channels with a guide), a key every 600 ms on Home.

```bash
npx webpack --mode production --devtool source-map --output-path /tmp/perfdist
```
```bash
taskset -c 0 npm run perf:bg -- --dist /tmp/perfdist --mock-cores 2,3 --cpu 4 --seconds 300 --out bg.json
```

`scripts/mock-xtream/bgperf.js` prints the key latency (p50 / p95 / max), long tasks and the provider requests per 10 s, the details asked
more than once, the main-thread time (task, script, layout, style) and the hottest functions of a CPU profile mapped to the sources (the
build's source maps). `--trace-at 45 --trace-s 15` adds a Chrome trace of 15 s, summed per thread and event (`trace.json` next to the
report). `--movies`, `--series`, `--live` change the catalog. Playwright as for the other scripts.
