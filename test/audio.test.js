'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const { EventEmitter } = require('node:events');
const { source, createDecoder, chooseTrack, categorize } = require('../lib/audio');
const settings = { youtube: true, soundcloud: true, attachments: true };
const entry = {
  title: 'Carefree',
  uploader: 'Kevin MacLeod',
  webpage_url: 'https://soundcloud.com/kevin-9-1/carefree',
  duration: 205,
};
const query = 'Kevin MacLeod Carefree';
function suite({ partial = false, stall = false } = {}) {
  const calls = [];
  function spawn(_program, args) {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      exitCode: null,
    });
    const finish = (n) => {
      if (child.exitCode !== null) return;
      child.exitCode = n;
      child.stdout.end();
      child.stderr.end();
      child.emit('close', n);
    };
    child.kill = () => finish(1);
    process.nextTick(() => {
      if (args.includes('pipe:1')) {
        child.stdin.pipe(child.stdout, { end: false });
        child.stdin.on('end', () => finish(0));
        return;
      }
      const q = args.at(-1);
      calls.push(q);
      if (q.startsWith('scsearch6:')) {
        child.stdout.write(JSON.stringify(entry) + '\n');
        finish(0);
      } else if (q === entry.webpage_url) {
        child.stdout.write('soundcloud-audio');
        finish(0);
      } else if (!stall) {
        if (partial) child.stdout.write('youtube-audio');
        child.stderr.write('HTTP Error 403: Forbidden https://private.example/token');
        finish(1);
      }
    });
    return child;
  }
  const decode = createDecoder({
    spawn,
    timeout: stall ? 60 : 3000,
    fetch: async (url) => {
      assert.equal(url.hostname, 'www.youtube.com');
      return Response.json({ title: 'Carefree', author_name: 'Kevin MacLeod - Topic' });
    },
  });
  return { decode, calls };
}
async function play(input, options, config = settings) {
  const { decode, calls } = suite(options);
  const track = source(input, config);
  const errors = [];
  const audio = decode(track, (msg) => errors.push(msg), config);
  let result = '';
  for await (const data of audio.stream) result += data.toString();
  audio.stop();
  return { result, errors, calls, track };
}
test('Ad aramasında 403 alınırsa yalnızca bir kez SoundCloud kaydına geçilir', async () => {
  const out = await play(query);
  assert.equal(out.result, 'soundcloud-audio');
  assert.equal(out.track.playingVia, 'soundcloud');
  assert.deepEqual(out.calls, ['ytsearch1:' + query, 'scsearch6:' + query, entry.webpage_url]);
  assert.deepEqual(out.errors, []);
});
test('Video bağlantısında başlık ve sanatçı adıyla aynı kayıt bulunur', async () => {
  const out = await play('https://youtu.be/abcdefghijk?t=15');
  assert.equal(out.calls[1], 'scsearch6:' + query);
  assert.equal(out.result, 'soundcloud-audio');
});
test('Bekleyen YouTube isteği zaman aşımından sonra yedek kaynağa geçer', async () => {
  const out = await play(query, { stall: true });
  assert.equal(out.result, 'soundcloud-audio');
});
test('Yedek kapalıysa başka kaynağa istek gitmez ve hassas hata ayrıntıları çıkmaz', async () => {
  const out = await play(query, {}, { ...settings, soundcloud: false });
  assert.equal(out.calls.length, 1);
  assert.equal(out.errors.length, 1);
  assert.match(out.errors[0], /403/);
  assert.doesNotMatch(out.errors[0], /private|token/);
});
test('Ses başladıktan sonra farklı bir kayıt başlatılmaz', async () => {
  const out = await play(query, { partial: true });
  assert.equal(out.result, 'youtube-audio');
  assert.equal(out.calls.length, 1);
  assert.equal(out.errors.length, 1);
});
test('Durdurma sırasında bekleyen akış ve alt süreçler iptal edilir', async () => {
  const { decode, calls } = suite({ stall: true });
  const errors = [];
  const audio = decode(source(query, settings), (e) => errors.push(e), settings);
  audio.stream.resume();
  await new Promise((resolve) => setImmediate(resolve));
  audio.stop();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ['ytsearch1:' + query]);
  assert.deepEqual(errors, []);
});
test('Kısa önizleme, farklı parça ve alan adı taklidi reddedilir', () => {
  const invalid = [
    { ...entry, duration: 30 },
    { ...entry, title: 'Carefree Remix' },
    { ...entry, title: 'Different song' },
    { ...entry, webpage_url: 'https://soundcloud.com.attacker.test/test/music' },
  ];
  assert.equal(chooseTrack(query, invalid), null);
  assert.equal(
    chooseTrack('Carefree', [{ ...entry, uploader: 'Başka sanatçı' }], 'Kevin MacLeod'),
    null,
  );
  assert.equal(
    chooseTrack(query, [{ ...entry, uploader: 'KevinMacLeod' }], 'Kevin MacLeod').input,
    entry.webpage_url,
  );
  assert.equal(chooseTrack(query, [...invalid, entry]).input, entry.webpage_url);
  assert.equal(source(entry.webpage_url + '?si=abc', settings).input, entry.webpage_url);
  assert.throws(() => source(entry.webpage_url, { ...settings, soundcloud: false }));
  assert.throws(() => source('https://soundcloud.com/example/sets/playlist', settings));
  assert.throws(() => source('https://example.org/soundcloud.com/user/song', settings));
  assert.equal(categorize('Sign in to confirm you’re not a bot', 'yt-dlp'), 'auth');
  assert.equal(categorize('HTTP Error 429', 'yt-dlp'), 'limit');
  assert.equal(categorize('Invalid data found', 'ffmpeg'), 'decode');
});
