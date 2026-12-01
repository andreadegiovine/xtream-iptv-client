import { maskSecrets, registerSecret, log } from '../../src/core/logger.js';

describe('logger', () => {
  test('masks stream URL credentials', () => {
    expect(maskSecrets('http://h:80/movie/bob/secret/12.mp4')).toBe('http://h:80/movie/***/***/12.mp4');
    expect(maskSecrets('http://h/live/u/p/5.m3u8')).toBe('http://h/live/***/***/5.m3u8');
  });

  test('masks query credentials', () => {
    expect(maskSecrets('http://h/player_api.php?username=bob&password=secret&action=x')).toBe(
      'http://h/player_api.php?username=***&password=***&action=x',
    );
  });

  test('masks M3U addresses without /live/, tokens and the credentials of the providers', () => {
    expect(maskSecrets('http://h:8080/bob/secret/12345')).toBe('http://h:8080/***/***/12345');
    expect(maskSecrets('open http://h/bob/secret/12345.ts now')).toBe('open http://h/***/***/12345.ts now');
    expect(maskSecrets('http://h/movie/bob/secret/9.mkv?token=abc&x=1')).toBe('http://h/movie/***/***/9.mkv?token=***&x=1');
    expect(maskSecrets('http://h/hls/a1b2c3d4e5f6g7h8i9j0k1l2m3/index.m3u8')).toBe('http://h/hls/***/index.m3u8');
    expect(maskSecrets('http://h/player_api.php?action=get_live_streams')).toBe('http://h/player_api.php?action=get_live_streams');
    expect(maskSecrets('https://image.tmdb.org/t/p/w500/abc.jpg')).toBe('https://image.tmdb.org/t/p/w500/abc.jpg');
    registerSecret('mario.rossi');
    registerSecret('p@ss w0rd!');
    registerSecret('ab'); // too short: not masked
    expect(maskSecrets('http://h/c/mario.rossi/p%40ss%20w0rd!/x.ts user mario.rossi ab')).toBe('http://h/c/***/***/x.ts user *** ab');
  });

  test('entries never contain secrets', () => {
    log.clear();
    log.info('calling', 'http://h/series/bob/secret/9.mkv');
    expect(log.entries()[0].message).not.toContain('secret');
  });
});
