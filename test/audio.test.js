'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough, Readable } = require('node:stream');
const { YoutubePlugin } = require('../lib/rhythm');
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
function suite({
  partial = false,
  stall = false,
  youtube = null,
  catalog,
  scResults = [entry],
  auth = false,
} = {}) {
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
      if (q.startsWith('scsearch12:')) {
        for (const item of scResults) child.stdout.write(JSON.stringify(item) + '\n');
        finish(0);
      } else if (q === entry.webpage_url) {
        child.stdout.write('soundcloud-audio');
        finish(0);
      } else if (!stall) {
        if (partial) child.stdout.write('youtube-audio');
        child.stderr.write(
          auth
            ? 'Sign in to confirm you’re not a bot'
            : 'HTTP Error 403: Forbidden https://private.example/token',
        );
        finish(1);
      }
    });
    return child;
  }
  const decode = createDecoder({
    youtube,
    spawn,
    timeout: stall ? 60 : 3000,
    fetch: async (url, options) => {
      if (catalog && url.hostname !== 'www.youtube.com') return catalog(url, options);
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
test('Rhythm araması ilk videonun yalnızca ses akışını açar, bağlantıda arama yapmaz', async () => {
  const searches = [],
    lookups = [],
    downloads = [];
  const youtube = new YoutubePlugin(
    {
      async getInfo(url) {
        lookups.push(url);
        return { videoDetails: { title: 'Carefree', lengthSeconds: '205' } };
      },
      download(info, options) {
        downloads.push(options);
        return Readable.from([Buffer.from('direct-audio')]);
      },
    },
    async (opts) => {
      searches.push(opts);
      return { videos: [{ videoId: 'invalid' }, { videoId: 'sMcWOaJFuw0', title: 'Carefree' }] };
    },
  );
  for (const q of [query, 'https://youtu.be/sMcWOaJFuw0']) {
    const out = await play(q, { youtube });
    assert.equal(out.result, 'direct-audio');
    assert.equal(out.track.playingTitle, 'Carefree');
    assert.equal(out.track.duration, 205);
    assert.deepEqual(out.calls, []);
    assert.deepEqual(out.errors, []);
  }
  assert.deepEqual(searches, [{ query, pages: 1 }]);
  assert.deepEqual(lookups, Array(2).fill('https://www.youtube.com/watch?v=sMcWOaJFuw0'));
  assert.equal(downloads.length, 2);
  assert.deepEqual(downloads[0].filter, { hasAudio: true, hasVideo: false });
  assert.equal(downloads[0].signal.aborted, true);
});
test('Yanıtsız arama kuyruğu kilitlemez ve yedek kaynak devreye girer', async () => {
  const youtube = new YoutubePlugin({}, () => new Promise(() => {}));
  const out = await play(query, { youtube, stall: true });
  assert.equal(out.result, 'soundcloud-audio');
  assert.deepEqual(out.errors, []);
});
test('YouTube listeleri alan adı, liste kimliği ve parça sınırıyla doğrulanır', async () => {
  const url = 'https://www.youtube.com/playlist?list=PL1234567890';
  const item = source(url + '&si=1', settings);
  assert.equal(item.input, url);
  assert.throws(() => source(url, { ...settings, youtube: false }));
  assert.throws(() => source(url + '%2Fabc', settings));
  assert.throws(() => source(url.replace('youtube.com', 'youtube.com.example.org'), settings));
  const plugin = new YoutubePlugin({
    async getPlaylist(input, opts) {
      assert.equal(input, url);
      assert.equal(opts.limit, 1);
      return {
        videos: [
          { id: 'sMcWOaJFuw0', title: 'Carefree' },
          { id: 'abcdefghijk', title: 'B' },
        ],
      };
    },
  });
  const result = await plugin.getPlaylist(item.input, 1, AbortSignal.timeout(2000));
  assert.equal(result.length, 1);
  assert.equal(result[0].input, 'https://www.youtube.com/watch?v=sMcWOaJFuw0');
});
test('Ad aramasında 403 alınırsa yalnızca bir kez SoundCloud kaydına geçilir', async () => {
  const out = await play(query);
  assert.equal(out.result, 'soundcloud-audio');
  assert.equal(out.track.playingVia, 'soundcloud');
  assert.deepEqual(out.calls, ['ytsearch1:' + query, 'scsearch12:' + query, entry.webpage_url]);
  assert.deepEqual(out.errors, []);
});
const catalogItem = {
  id: 'Ax89Q',
  title: 'Carefree',
  user: { name: 'Kevin MacLeod' },
  duration: 205,
  is_streamable: true,
};
const enabled = { ...settings, audius: true };
const streamResponse = (body = 'audius-audio') =>
  new Response(body, { headers: { 'content-type': 'audio/mpeg' } });
test('YouTube oturum doğrulaması isterse Audius’tan tam kayıt açılır, sonraki arama beklemez', async () => {
  const requests = [];
  const { decode, calls } = suite({
    auth: true,
    catalog: async (url, opts) => {
      requests.push(url.pathname);
      if (url.pathname.endsWith('/search')) {
        assert.equal(url.searchParams.get('query'), query);
        return Response.json({
          data: [
            { ...catalogItem, id: 'fake0', duration: 30 },
            { ...catalogItem, id: 'fake1', is_stream_gated: true },
            { ...catalogItem, id: 'fake2', title: 'Carefree Remix' },
            catalogItem,
          ],
        });
      }
      assert.equal(opts.redirect, 'manual');
      return streamResponse();
    },
  });
  for (const q of [query, 'https://youtu.be/abcdefghijk']) {
    const track = source(q, enabled);
    let data = '';
    const a = decode(track, assert.fail, enabled);
    for await (const chunk of a.stream) data += chunk.toString();
    a.stop();
    assert.equal(data, 'audius-audio');
    assert.equal(track.playingVia, 'audius');
  }
  assert.deepEqual(calls, ['ytsearch1:' + query]);
  assert.deepEqual(requests, [
    '/v1/tracks/search',
    '/v1/tracks/Ax89Q/stream',
    '/v1/tracks/search',
    '/v1/tracks/Ax89Q/stream',
  ]);
});
test('Audius ilk akış sessiz veya erişilemezse başka tam kaydı dener', async () => {
  const hosts = [];
  const result = await play(
    query,
    {
      auth: true,
      catalog: async (url) => {
        hosts.push(url.hostname);
        if (url.pathname.endsWith('/search'))
          return Response.json({
            data: ['test0', 'test1', 'test2'].map((id) => ({ ...catalogItem, id })),
          });
        if (url.pathname.includes('test0')) return streamResponse(Buffer.alloc(4096));
        if (url.pathname.includes('test1')) return Response.redirect('http://127.0.0.1/secret');
        return streamResponse();
      },
    },
    enabled,
  );
  assert.deepEqual(hosts, Array(4).fill('api.audius.co'));
  assert.equal(result.result, 'audius-audio');
  assert.deepEqual(result.errors, []);
});
test('Audius eşleşmezse SoundCloud’da açılamayan ilk kayıt ve kopyası atlanır', async () => {
  const bad = { ...entry, webpage_url: 'https://soundcloud.com/unknown/bad' };
  const result = await play(
    query,
    { catalog: async () => Response.json({ data: [] }), scResults: [bad, bad, entry] },
    enabled,
  );
  assert.equal(result.result, 'soundcloud-audio');
  assert.deepEqual(result.calls, [
    'ytsearch1:' + query,
    'scsearch12:' + query,
    bad.webpage_url,
    entry.webpage_url,
  ]);
  assert.deepEqual(result.errors, []);
});
test('Tek kaynak olarak Audius seçilince YouTube ve SoundCloud kullanılmaz', async () => {
  const result = await play(
    query,
    {
      catalog: async (url) =>
        url.pathname.endsWith('/search') ? Response.json({ data: [catalogItem] }) : streamResponse(),
    },
    { ...enabled, youtube: false, soundcloud: false },
  );
  assert.equal(result.result, 'audius-audio');
  assert.deepEqual(result.calls, []);
  assert.deepEqual(result.errors, []);
});
test('Video bağlantısında başlık ve sanatçı adıyla aynı kayıt bulunur', async () => {
  const out = await play('https://youtu.be/abcdefghijk?t=15');
  assert.equal(out.calls[1], 'scsearch12:' + query);
  assert.equal(out.result, 'soundcloud-audio');
});
test('Aynı başlıkta resmî video önce gelir, istenen sözlü sürüm korunur', async () => {
  const videos = [
    { videoId: 'J7MFQAB6R-Q', title: 'Empire of the Sun - We Are The People (Lyrics)' },
    { videoId: 'hN5X4kGhAtU', title: 'Empire Of The Sun - We Are The People (Official Music Video)' },
  ];
  const plugin = new YoutubePlugin({}, async () => ({ videos }));
  const results = await plugin.search('We are the people', AbortSignal.timeout(1000));
  assert.match(results[0].input, /hN5X4kGhAtU$/);
  const lyrics = await plugin.search('We are the people lyrics', AbortSignal.timeout(1000));
  assert.match(lyrics[0].input, /J7MFQAB6R-Q$/);
});
test('We are the people için yanlış sanatçı veya remiks kendiliğinden çalınmaz', async () => {
  const title = 'Empire Of The Sun - We Are The People';
  const youtube = new YoutubePlugin(
    {
      async getInfo() {
        throw new Error('Sign in to confirm you’re not a bot');
      },
    },
    async () => ({ videos: [{ videoId: 'hN5X4kGhAtU', title: title + ' (Official Music Video)' }] }),
  );
  const { decode, calls } = suite({
    youtube,
    scResults: [
      { ...entry, title: 'We Are The People', uploader: 'Empire Of The Sun', duration: 30 },
      { ...entry, title: title + ' (Short Version)' },
    ],
    catalog: async (url) => {
      assert.equal(url.searchParams.get('query'), title);
      return Response.json({
        data: [
          { ...catalogItem, title: 'We Are The People', user: { name: 'Another Band' } },
          { ...catalogItem, title: title + ' (Gaby Bau Rmix)' },
        ],
      });
    },
  });
  const track = source('We are the people', enabled);
  let result;
  const audio = decode(
    track,
    (error, versions) => {
      result = { error, versions };
    },
    enabled,
  );
  for await (const data of audio.stream) assert.fail('wrong recording');
  audio.stop();
  assert.match(result.error, /Orijinal kayıt açılamadı/);
  assert.equal(result.versions.length, 1);
  assert.equal(result.versions[0].input, catalogItem.id);
  assert.deepEqual(calls, ['scsearch12:' + title]);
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
