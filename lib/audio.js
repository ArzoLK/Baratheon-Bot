'use strict';
const { spawn } = require('node:child_process');
const { Readable } = require('node:stream');
const fs = require('node:fs');
const path = require('node:path');
const { check } = require('./settings');
const { youtube, video } = require('./rhythm');

function soundCloudUrl(url) {
  if (
    !url ||
    url.username ||
    url.password ||
    url.port ||
    url.protocol !== 'https:' ||
    !['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com'].includes(url.hostname) ||
    !/^\/[a-z0-9_-]+\/[a-z0-9_-]+\/?$/i.test(url.pathname) ||
    /^\/(?:discover|search|you|stream|charts|stations|tags|sets)\//i.test(url.pathname) ||
    /\/(?:sets|albums|reposts|tracks|likes|followers|following)\/?$/i.test(url.pathname)
  )
    return null;
  return 'https://soundcloud.com' + url.pathname.replace(/\/$/, '');
}

function source(raw, config) {
  const q = typeof raw === 'string' && raw.trim();
  check(q && q.length <= 2500, 'Şarkı adı veya desteklenen bir bağlantı gir.');
  if (/^https?:\/\//i.test(q)) {
    const url = URL.parse(q);
    check(url && !url.username && !url.password && !url.port, 'Bağlantı geçersiz.');
    if (['cdn.discordapp.com', 'media.discordapp.net'].includes(url.hostname)) {
      check(
        config.attachments &&
          url.protocol === 'https:' &&
          /^\/attachments\/\d+\/\d+\/[^/]+\.(mp3|wav|ogg|flac|m4a|webm|opus)$/i.test(url.pathname),
        'İzinli bir Discord ses dosyası seç.',
      );
      return { kind: 'file', input: url.href, title: url.pathname.split('/').pop().slice(0, 150) };
    }
    const sc = soundCloudUrl(url);
    if (sc) {
      check(config.soundcloud, 'SoundCloud kapalı.');
      return {
        kind: 'soundcloud',
        input: sc,
        title: sc.split('/').slice(-2).join(' · ').replaceAll('-', ' ').slice(0, 180),
      };
    }
    const short = url.hostname === 'youtu.be';
    check(
      config.youtube &&
        (short ||
          ['youtube.com', 'www.youtube.com', 'music.youtube.com', 'm.youtube.com'].includes(
            url.hostname,
          )),
      'YouTube, SoundCloud veya Discord ses dosyası bağlantısı kullan.',
    );
    if (!short && url.pathname === '/playlist') {
      const list = url.searchParams.get('list');
      check(/^[\w-]{10,100}$/.test(list || ''), 'Geçerli bir YouTube listesi seç.');
      return { kind: 'playlist', input: 'https://www.youtube.com/playlist?list=' + list };
    }
    const id = short
      ? url.pathname.slice(1).split('/')[0]
      : url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1] || url.searchParams.get('v');
    check(/^[a-zA-Z0-9_-]{11}$/.test(id || ''), 'Tek bir YouTube videosu seç.');
    return video(id);
  }
  check(
    (config.youtube || config.soundcloud) &&
      q.length <= 180 &&
      !q.includes('://') &&
      !/[\r\n\0]/.test(q),
    'Arama kapalı veya arama metni geçersiz.',
  );
  return {
    kind: config.youtube ? 'youtube' : 'soundcloud',
    input: (config.youtube ? 'ytsearch1:' : 'scsearch1:') + q,
    query: q,
    title: q,
  };
}

function clean(text) {
  return String(text || '')
    .replace(
      /\b(?:official|music video|official audio|lyrics?|audio|video|clip|hd|4k|klip|şarkı sözleri|topic)\b/gi,
      ' ',
    )
    .replace(/[\p{C}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}
function words(value) {
  return (
    clean(value)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replaceAll('ı', 'i')
      .match(/[\p{L}\p{N}]+/gu) || []
  );
}
function chooseTrack(query, entries, expectedArtist = '') {
  const wanted = words(query);
  const required = words(expectedArtist).join('');
  if (!wanted.length) return null;
  const matches = [];
  for (const item of entries) {
    const input = soundCloudUrl(URL.parse(item.webpage_url || ''));
    const length = Number(item.duration);
    if (!input || !item.title || !Number.isFinite(length) || length <= 30 || length > 3600) continue;
    const title = words(item.title);
    const artist = words(item.uploader);
    const combined = [...title, ...artist].join('');
    if (required && !combined.includes(required)) continue;
    const matched = wanted.filter((w) => combined.includes(w));
    if (!title.some((w) => wanted.includes(w)) && !title.join('').includes(wanted.join(''))) continue;
    if (matched.length / wanted.length < 0.7) continue;
    const extra = title.filter((w) => !wanted.includes(w));
    if (
      extra.some((w) =>
        [
          'remix',
          'cover',
          'slowed',
          'sped',
          'nightcore',
          'karaoke',
          'instrumental',
          'preview',
          'snippet',
        ].includes(w),
      )
    )
      continue;
    const artistMatch = artist.length && wanted.join('').includes(artist.join(''));
    const score =
      matched.length / wanted.length -
      extra.length * 0.03 +
      (artistMatch ? 0.2 : 0) +
      (title.join('') === wanted.join('') ? 0.1 : 0);
    matches.push({
      score,
      kind: 'soundcloud',
      input,
      title: [item.uploader, item.title]
        .filter(Boolean)
        .join(' · ')
        .replace(/[\r\n]/g, ' ')
        .slice(0, 180),
    });
  }
  return matches.sort((a, b) => b.score - a.score)[0] || null;
}

// Ham hata metni URL, imza veya platforma ait tanımlayıcı içerebilir. Yalnızca sınıflandırmayı göster.
function categorize(stderr, tool) {
  if (
    /Sign in to confirm|not a bot|login required|requires authentication|sign in to view/i.test(stderr)
  )
    return 'auth';
  if (/HTTP Error 403|403 Forbidden|access denied/i.test(stderr)) return 'denied';
  if (/HTTP Error 429|Too Many Requests/i.test(stderr)) return 'limit';
  if (/No module named|no such option|executable not found|does not support this version/i.test(stderr))
    return 'install';
  if (/timed? out|ENOTFOUND|network is unreachable|Name or service not known/i.test(stderr))
    return 'network';
  if (/challenge solving failed|js runtime|yt.dlp.ejs|nsig extraction failed/i.test(stderr))
    return 'runtime';
  if (/video unavailable|private video|not available|copyright|age.restricted/i.test(stderr))
    return 'unavailable';
  if (/requested format is not available|no video formats/i.test(stderr)) return 'format';
  return tool === 'ffmpeg' ? 'decode' : 'source';
}
const reasons = {
  auth: 'oturum doğrulaması istedi',
  denied: 'erişimi reddetti (403)',
  limit: 'istek sınırına ulaşıldı (429)',
  network: 'bağlantı zaman aşımı',
  runtime: 'JavaScript çözümleyicisi çalışmadı',
  install: 'ses aracı eksik veya eski',
  unavailable: 'parça erişime kapalı',
  format: 'uygun ses biçimi bulunamadı',
  decode: 'FFmpeg sesi çözemedi',
  source: 'ses alınamadı',
  match: 'uygun bir tam kayıt bulunamadı',
  lookup: 'video başlığı alınamadı',
  file: 'dosya açılamadı veya süresi doldu',
};
class PlaybackError extends Error {}
function failure(code, tool) {
  return Object.assign(new PlaybackError(code), { reason: code, tool });
}
const label = { youtube: 'YouTube', soundcloud: 'SoundCloud', file: 'Discord' };

function createDecoder(options = {}) {
  const plugin = options.youtube === undefined ? youtube : options.youtube;
  const launch = options.spawn || spawn;
  const request = options.fetch || ((...args) => fetch(...args));
  const media = options.media || path.resolve(__dirname, '../.media');
  const bundled = fs.existsSync(path.join(media, 'yt_dlp'));
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    LANG: 'C.UTF-8',
    SystemRoot: process.env.SystemRoot,
    PYTHONIOENCODING: 'utf-8',
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONPATH: media,
  };
  function start(tool, args, signal) {
    const child = launch(
      tool === 'ffmpeg'
        ? process.env.FFMPEG_PATH || 'ffmpeg'
        : bundled
          ? options.python || 'python3'
          : process.env.YTDLP_PATH || 'yt-dlp',
      args,
      {
        windowsHide: true,
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
        env,
      },
    );
    let stderr = '';
    child.stdin.on('error', () => {});
    child.stderr.on('data', (b) => {
      stderr = (stderr + b.toString()).slice(-8192);
    });
    const kill = () => {
      if (child.exitCode === null && !child.killed) child.kill('SIGKILL');
    };
    signal.addEventListener('abort', kill, { once: true });
    const done = new Promise((resolve) => {
      child.once('error', () => resolve(failure('install', tool)));
      child.once('close', (code) => {
        signal.removeEventListener('abort', kill);
        resolve(code === 0 ? null : failure(categorize(stderr, tool), tool));
      });
    });
    return { child, done };
  }
  function extract(args, signal) {
    return start(
      'yt-dlp',
      [
        ...(bundled ? ['-m', 'yt_dlp'] : []),
        '--ignore-config',
        '--no-cache-dir',
        '--no-playlist',
        '--js-runtimes',
        'node:' + process.execPath,
        '--socket-timeout',
        '8',
        '--retries',
        '1',
        '--extractor-retries',
        '1',
        '--no-progress',
        '--quiet',
        ...args,
      ],
      signal,
    );
  }
  async function lookup(track, signal) {
    let query = track.query;
    let expectedArtist = '';
    if (!query) {
      const url = new URL('https://www.youtube.com/oembed');
      url.searchParams.set('url', track.input);
      url.searchParams.set('format', 'json');
      const res = await request(url, {
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      });
      if (!res.ok) throw failure('lookup', 'oembed');
      const info = await res.json();
      const title = clean(info.title);
      if (!title) throw failure('lookup', 'oembed');
      const [artist, song] = title.split(/\s+[-–—|]\s+/, 2);
      const author = clean(String(info.author_name || '').replace(/\s*-\s*topic$|vevo$/i, ''));
      expectedArtist = song ? artist : author;
      query =
        !author || song || words(title).join('').includes(words(author).join(''))
          ? title
          : author + ' ' + title;
    }
    signal.throwIfAborted();
    const search = extract(
      [
        '--flat-playlist',
        '--print',
        '%(.{title,uploader,webpage_url,duration})j',
        '--',
        'scsearch6:' + query,
      ],
      signal,
    );
    let raw = '';
    search.child.stdout.setEncoding('utf8');
    for await (const chunk of search.child.stdout) {
      raw += chunk;
      if (raw.length > 65536) throw failure('match', 'search');
    }
    const error = await search.done;
    if (error) throw error;
    const found = chooseTrack(
      query,
      raw
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
      expectedArtist,
    );
    if (!found) throw failure('match', 'search');
    return found;
  }
  async function* pcm(track, signal, direct) {
    signal.throwIfAborted();
    let body;
    if (direct) {
      body = await plugin.getStream(track, signal);
    } else if (track.kind === 'file') {
      const res = await request(track.input, { redirect: 'error', signal });
      if (!res.ok || !res.body) throw failure('file', 'fetch');
      body = Readable.fromWeb(res.body);
    }
    if (body) {
      if (signal.aborted) body.destroy();
      else signal.addEventListener('abort', () => body.destroy(), { once: true });
    }
    signal.throwIfAborted();
    const ff = start(
      'ffmpeg',
      [
        '-nostdin',
        '-loglevel',
        'error',
        '-protocol_whitelist',
        'pipe',
        '-i',
        'pipe:0',
        '-vn',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-f',
        's16le',
        'pipe:1',
      ],
      signal,
    );
    const upstream = body
      ? null
      : extract(
          [
            '-f',
            'bestaudio[acodec=opus]/bestaudio/best',
            '-o',
            '-',
            '--',
            track.resolvedUrl || track.input,
          ],
          signal,
        );
    const incoming = body || upstream.child.stdout;
    let readFailure;
    incoming.on('error', (err) => {
      readFailure = direct
        ? failure(categorize(err.message), 'ytdl-core')
        : failure(body ? 'file' : 'source', body ? 'fetch' : 'yt-dlp');
      ff.child.stdin.end();
    });
    incoming.pipe(ff.child.stdin);
    let received = false;
    for await (const chunk of ff.child.stdout) {
      if (!chunk.length) continue;
      received = true;
      yield chunk;
    }
    const conversion = await ff.done;
    if (conversion?.reason === 'install') throw conversion;
    // Girdi yoksa FFmpeg de hata verir. Önce asıl kaynağın dönüş koduna bak.
    const sourceError =
      conversion && upstream
        ? await Promise.race([upstream.done, new Promise((resolve) => setTimeout(resolve, 300))])
        : await upstream?.done;
    const fault = sourceError || readFailure || conversion;
    if (fault) throw fault;
    if (!received) throw failure('source', direct ? 'ytdl-core' : body ? 'fetch' : 'yt-dlp');
  }

  return function decode(track, fail, config = {}, progress = () => {}) {
    let stopped = false;
    let current;
    let started = false;
    const errors = new Map();
    const stop = () => {
      stopped = true;
      current?.abort();
    };
    async function* streamAudio() {
      const attempts = [];
      if (track.kind === 'youtube' && plugin)
        attempts.push({
          direct: true,
          provider: 'youtube',
          wait: 12000,
          phase: track.query ? 'YouTube’da aranıyor' : 'YouTube sesi yükleniyor',
        });
      attempts.push({
        provider: track.kind,
        wait: 20000,
        phase: attempts.length
          ? 'YouTube sesi yeniden deneniyor'
          : label[track.kind] + ' sesi yükleniyor',
      });
      if (track.kind === 'youtube' && config.soundcloud)
        attempts.push({
          lookupNeeded: true,
          provider: 'soundcloud',
          wait: 26000,
          phase: 'SoundCloud’da aynı şarkı aranıyor',
        });
      for (const { direct, provider, lookupNeeded, wait, phase } of attempts) {
        if (stopped) return;
        progress(phase);
        const controller = (current = new AbortController());
        let timeout = false;
        const timer = setTimeout(() => {
          timeout = true;
          controller.abort();
        }, options.timeout || wait);
        try {
          const selected = lookupNeeded ? await lookup(track, controller.signal) : track;
          for await (const chunk of pcm(selected, controller.signal, direct)) {
            if (stopped) return;
            if (timeout) throw failure('network', 'timeout');
            if (!started) {
              clearTimeout(timer);
              started = true;
              track.playingVia = provider;
              track.playingTitle = selected.title;
              console.info(
                '[Müzik]',
                provider,
                direct ? 'ytdl-core' : provider === 'file' ? 'fetch' : 'yt-dlp',
                'pcm',
              );
            }
            yield chunk;
          }
          if (!timeout) return;
          throw failure('network', 'timeout');
        } catch (err) {
          if (stopped) return;
          const known = err instanceof PlaybackError;
          const reason = timeout
            ? 'network'
            : known
              ? err.reason
              : provider === 'file'
                ? 'file'
                : categorize(err?.message);
          const tool = timeout ? 'timeout' : known ? err.tool : direct ? 'ytdl-core' : 'stream';
          const details = label[provider] + ' · ' + (reasons[reason] || reasons.source);
          if (!errors.has(provider) || reason !== 'install') errors.set(provider, details);
          console.warn('[Müzik]', provider, tool, reason);
          if (
            !started &&
            reason !== 'install' &&
            (direct || (provider === 'youtube' && config.soundcloud))
          )
            continue;
          const message =
            [...errors.values()].join(' / ') +
            '.' +
            (provider === 'file' ? '' : ' /cal dosya ile bir ses dosyası da seçebilirsin.');
          // Akışın bitişi ile oynatıcının Idle olayı aynı parçayı iki kez atlamamalı.
          if (!stopped) fail(message);
          return;
        } finally {
          clearTimeout(timer);
          controller.abort();
        }
      }
    }
    const stream = Readable.from(streamAudio(), { objectMode: false });
    return {
      stream,
      stop() {
        stop();
        stream.destroy();
      },
    };
  };
}
const decode = createDecoder();
module.exports = { source, decode, chooseTrack, categorize, createDecoder };
