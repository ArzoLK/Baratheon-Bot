'use strict';
const { spawn } = require('node:child_process');
const { Readable } = require('node:stream');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { check } = require('./settings');
const { youtube, video } = require('./rhythm');
const audius = require('./audius');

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
    (config.youtube || config.soundcloud || config.audius) &&
      q.length <= 180 &&
      !q.includes('://') &&
      !/[\r\n\0]/.test(q),
    'Arama kapalı veya arama metni geçersiz.',
  );
  return {
    kind: config.youtube ? 'youtube' : config.soundcloud ? 'soundcloud' : 'audius',
    input: (config.youtube ? 'ytsearch1:' : config.soundcloud ? 'scsearch1:' : '') + q,
    query: q,
    title: q,
  };
}

function clean(text) {
  return String(text || '')
    .replace(
      /\b(?:official|music video|official audio|lyrics?|audio|video|clip|hq|hd|4k|klip|şarkı sözleri|topic)\b/gi,
      ' ',
    )
    .replace(/\(\s*\)|\[\s*\]|[\p{C}]/gu, ' ')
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
function rankedTracks(query, entries, expectedArtist = '', kind = 'soundcloud', versions) {
  const wanted = words(query);
  const required = words(expectedArtist).join('');
  if (!wanted.length) return [];
  const matches = [];
  for (const item of entries) {
    const input = kind === 'audius' ? item.input : soundCloudUrl(URL.parse(item.webpage_url || ''));
    const length = Number(item.duration);
    if (
      !input ||
      !item.title ||
      !Number.isFinite(length) ||
      length <= 30 ||
      length > 3600 ||
      item.availability === 'premium_only' ||
      item.availability === 'subscriber_only'
    )
      continue;
    const title = words(item.title);
    const artist = words(item.artist || item.uploader);
    const combined = [...title, ...artist].join('');
    if (required && !combined.includes(required)) continue;
    const matched = wanted.filter(
      (w) => title.includes(w) || artist.includes(w) || (w.length >= 3 && artist.join('').includes(w)),
    );
    if (!title.some((w) => wanted.includes(w)) && !title.join('').includes(wanted.join(''))) continue;
    if (matched.length / wanted.length < 0.8 && !combined.includes(wanted.join(''))) continue;
    const extra = title.filter((w) => !wanted.includes(w));
    if (
      versions &&
      kind === 'audius' &&
      versions.length < 2 &&
      extra.some((w) => ['remix', 'rework', 'rmix', 'rmx'].includes(w)) &&
      wanted.every((w) => title.includes(w) || artist.includes(w)) &&
      !extra.some((w) => ['mashup', 'preview', 'short', 'snippet', 'instrumental', 'cover'].includes(w))
    ) {
      versions.push({ kind, input, title: item.title.replace(/[\r\n]/g, ' ').slice(0, 180) });
    }
    if (
      extra.some((w) =>
        [
          'remix',
          'mix',
          'rmix',
          'rmx',
          'rework',
          'edit',
          'bootleg',
          'tekk',
          'short',
          'loop',
          'flip',
          'reverb',
          'tiktok',
          'megamix',
          'ringtone',
          'instumental',
          'akustik',
          'acoustic',
          'live',
          'mashup',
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
    const artistMatch =
      artist.length &&
      (artist.every((word) => wanted.includes(word)) ||
        (artist.join('').length >= 4 && wanted.join('').startsWith(artist.join(''))));
    const score =
      matched.length / wanted.length -
      extra.length * 0.03 +
      (artistMatch ? 0.2 : 0) +
      (title.join('') === wanted.join('') ? 0.1 : 0);
    matches.push({
      score,
      kind,
      input,
      title: [artistMatch || !title.join('').includes(wanted.join('')) ? item.uploader : '', item.title]
        .filter(Boolean)
        .join(' · ')
        .replace(/[\r\n]/g, ' ')
        .slice(0, 180),
    });
  }
  matches.sort((a, b) => b.score - a.score);
  const seen = new Set();
  return matches.filter((t) => !seen.has(t.input) && seen.add(t.input)).slice(0, 3);
}
function chooseTrack(query, entries, expectedArtist) {
  return rankedTracks(query, entries, expectedArtist)[0] || null;
}

// Ham hata metni URL, imza veya platforma ait tanımlayıcı içerebilir. Yalnızca sınıflandırmayı göster.
function categorize(stderr, tool) {
  if (
    /Sign in to confirm|not a bot|login required|requires authentication|sign in to view/i.test(stderr)
  )
    return 'auth';
  if (/HTTP Error 401|401 Unauthorized/i.test(stderr)) return 'auth';
  if (/HTTP Error 403|403 Forbidden|access denied|HTTP 403/i.test(stderr)) return 'denied';
  if (/HTTP Error 429|Too Many Requests/i.test(stderr)) return 'limit';
  if (/No module named|no such option|executable not found|does not support this version/i.test(stderr))
    return 'install';
  if (/timed? out|ENOTFOUND|network is unreachable|Name or service not known/i.test(stderr))
    return 'network';
  if (/challenge solving failed|js runtime|yt.dlp.ejs|nsig extraction failed/i.test(stderr))
    return 'runtime';
  if (
    /video unavailable|private video|not available|copyright|age.restricted|HTTP Error 404|not playable|geo.restricted|not streamable/i.test(
      stderr,
    )
  )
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
const label = { youtube: 'YouTube', soundcloud: 'SoundCloud', audius: 'Audius', file: 'Discord' };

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
    // yt-dlp can write HLS fragments even when output is piped to stdout.
    const directory =
      tool === 'yt-dlp' && !options.spawn
        ? fs.mkdtempSync(path.join(os.tmpdir(), 'brth-audio-'))
        : undefined;
    const child = launch(
      tool === 'ffmpeg'
        ? process.env.FFMPEG_PATH || 'ffmpeg'
        : bundled
          ? options.python || 'python3'
          : process.env.YTDLP_PATH || 'yt-dlp',
      args,
      {
        windowsHide: true,
        cwd: directory,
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
        if (directory)
          fs.rm(directory, { recursive: true, force: true, maxRetries: 2 }, (err) => {
            if (err) console.warn('[Müzik] temporary files cleanup failed');
          });
        if (code === 0) return resolve(null);
        const error = failure(categorize(stderr, tool), tool);
        error.botCheck = /not a bot/i.test(stderr);
        resolve(error);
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
  async function terms(track, signal) {
    let query = track.query;
    let expectedArtist = '';
    if (query && track.resolvedUrl) {
      const title = clean(track.title);
      const [artist, song] = title.split(/\s+[-–—|]\s+/, 2);
      if (song && artist && words(query).some((word) => words(song).includes(word))) {
        expectedArtist = artist;
        query = title;
      }
    }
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
    return { query: clean(query) || query, expectedArtist };
  }
  async function lookup({ query, expectedArtist }, kind, signal, versions) {
    signal.throwIfAborted();
    if (kind === 'audius') {
      const matches = rankedTracks(
        query,
        await audius.search(query, request, signal),
        expectedArtist,
        kind,
        versions,
      );
      if (!matches.length) throw failure('match', 'search');
      return matches;
    }
    const search = extract(
      [
        '--flat-playlist',
        '--print',
        '%(.{title,uploader,artist,webpage_url,duration,availability})j',
        '--',
        'scsearch12:' + query,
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
    const found = rankedTracks(
      query,
      raw
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
      expectedArtist,
    );
    if (!found.length) throw failure('match', 'search');
    return found;
  }
  async function* pcm(track, signal, direct) {
    signal.throwIfAborted();
    let body;
    if (direct) {
      body = await plugin.getStream(track, signal);
    } else if (track.kind === 'audius') {
      body = Readable.fromWeb(await audius.stream(track.input, request, signal));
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
            track.kind === 'soundcloud'
              ? 'bestaudio[format_id!*=preview]/best[format_id!*=preview]'
              : 'bestaudio[acodec=opus]/bestaudio/best',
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
      readFailure =
        track.kind === 'audius'
          ? failure('network', 'stream')
          : direct
            ? failure(categorize(err.message), 'ytdl-core')
            : failure(body ? 'file' : 'source', body ? 'fetch' : 'yt-dlp');
      ff.child.stdin.end();
    });
    incoming.pipe(ff.child.stdin);
    let received = false;
    let quiet = 0;
    for await (const chunk of ff.child.stdout) {
      if (!chunk.length) continue;
      // Do not commit to a silent alternative. PCM is 48 kHz signed 16-bit stereo.
      if (!received && (track.kind === 'audius' || track.kind === 'soundcloud')) {
        let audible = false;
        for (let i = 0; i + 1 < chunk.length; i += 2) {
          if (Math.abs(chunk.readInt16LE(i)) > 64) {
            audible = true;
            break;
          }
        }
        if (!audible && chunk.length % 4 === 0) {
          quiet += chunk.length;
          if (quiet >= 48000 * 4 * 10) throw failure('source', 'silent');
          continue;
        }
      }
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

  let youtubeRetryAt = 0;
  return function decode(track, fail, config = {}, progress = () => {}) {
    const lifetime = new AbortController();
    let started = false;
    const errors = new Map();
    const stop = () => lifetime.abort();

    async function* streamAudio() {
      const versions = [];
      const attempts = [];
      const alternatives = config.audius || config.soundcloud;
      if (track.kind === 'youtube') {
        if (Date.now() >= youtubeRetryAt || !alternatives) {
          if (plugin)
            attempts.push({
              provider: 'youtube',
              direct: true,
              wait: 11000,
              phase: track.query ? 'YouTube’da aranıyor' : 'YouTube sesi yükleniyor',
            });
          attempts.push({
            provider: 'youtube',
            wait: 14000,
            phase: plugin ? 'YouTube sesi yeniden deneniyor' : 'YouTube sesi yükleniyor',
          });
        } else {
          errors.set('youtube', 'YouTube · doğrulama istediği için geçici olarak bekletiliyor');
          if (track.query && !track.resolvedUrl && plugin?.search) {
            progress('YouTube’da sanatçı ve şarkı bulunuyor');
            const searchSignal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(4000)]);
            const first = (await plugin.search(track.query, searchSignal).catch(() => []))[0];
            if (first) {
              track.resolvedUrl = first.input;
              track.title = first.title;
            }
          }
        }
      }
      if (track.kind === 'youtube' || track.query) {
        if (config.audius || track.kind === 'audius')
          attempts.push({ provider: 'audius', search: true, wait: 13000, phase: 'Audius’ta aranıyor' });
        if (config.soundcloud || track.kind === 'soundcloud')
          attempts.push({
            provider: 'soundcloud',
            search: true,
            wait: 21000,
            phase: 'SoundCloud’da aranıyor',
          });
      } else {
        attempts.push({
          provider: track.kind,
          wait: 20000,
          phase: label[track.kind] + ' sesi yükleniyor',
        });
      }
      let searchTerms;
      let skipYoutube = false;
      for (const { direct, provider, search, wait, phase } of attempts) {
        if (lifetime.signal.aborted) return;
        if (provider === 'youtube' && skipYoutube) continue;
        progress(phase);
        const controller = new AbortController();
        const signal = AbortSignal.any([lifetime.signal, controller.signal]);
        const timer = setTimeout(() => controller.abort(), options.timeout || wait);
        let tool = search
          ? 'search'
          : direct
            ? 'ytdl-core'
            : provider === 'file'
              ? 'fetch'
              : provider === 'audius'
                ? 'stream'
                : 'yt-dlp';
        try {
          let choices = [track];
          if (search) {
            searchTerms ??= await terms(track, signal);
            choices = await lookup(searchTerms, provider, signal, versions);
            tool = provider === 'audius' ? 'stream' : 'yt-dlp';
          }
          for (const [index, selected] of choices.entries()) {
            signal.throwIfAborted();
            const candidate = new AbortController();
            const candidateSignal = AbortSignal.any([signal, candidate.signal]);
            const next = index + 1 < choices.length;
            const candidateTimer = next
              ? setTimeout(() => candidate.abort(), provider === 'audius' ? 5500 : 9500)
              : null;
            try {
              for await (const chunk of pcm(selected, candidateSignal, direct)) {
                if (lifetime.signal.aborted) return;
                candidateSignal.throwIfAborted();
                if (!started) {
                  clearTimeout(timer);
                  clearTimeout(candidateTimer);
                  started = true;
                  track.playingVia = provider;
                  track.playingTitle = selected.title;
                  console.info('[Müzik]', provider, tool, 'pcm');
                }
                yield chunk;
              }
              candidateSignal.throwIfAborted();
              return;
            } catch (err) {
              if (started || signal.aborted || !next || err?.reason === 'install') throw err;
              console.warn('[Müzik]', provider, 'candidate failed', index + 1);
            } finally {
              clearTimeout(candidateTimer);
              candidate.abort();
            }
          }
        } catch (err) {
          if (lifetime.signal.aborted) return;
          const known = err instanceof PlaybackError;
          const reason =
            signal.aborted || err?.name === 'TimeoutError'
              ? 'network'
              : known
                ? err.reason
                : provider === 'file'
                  ? 'file'
                  : categorize(err?.message);
          const stage = signal.aborted ? 'timeout' : known ? err.tool : tool;
          console.warn('[Müzik]', provider, stage, reason);
          if (provider === 'youtube' && !started && ['auth', 'limit'].includes(reason)) {
            skipYoutube = true;
            if (
              reason === 'limit' ||
              (reason === 'auth' && (err?.botCheck || /not a bot/i.test(err?.message)))
            )
              youtubeRetryAt = Date.now() + 5 * 60 * 1000;
          }
          const explanation =
            reason === 'source' && tool === 'search'
              ? 'arama tamamlanamadı'
              : reasons[reason] || reasons.source;
          const details = label[provider] + ' · ' + explanation;
          if (started) errors.clear();
          if (!errors.has(provider) || reason !== 'install') errors.set(provider, details);
          if (started || (reason === 'install' && stage === 'ffmpeg')) break;
        } finally {
          clearTimeout(timer);
          controller.abort();
        }
      }
      if (!lifetime.signal.aborted) {
        if (!started && versions.length && config.audius) {
          fail(
            'Orijinal kayıt açılamadı. ' +
              [...errors.values()].join(' / ') +
              '.\nBaşka bir sürüm seçebilirsin.\n' +
              versions.map((v, i) => i + 1 + '. ' + v.title).join('\n'),
            versions,
          );
          return;
        }
        const hint =
          track.kind === 'file' || !config.attachments
            ? ''
            : ' /cal dosya ile bir ses dosyası da seçebilirsin.';
        fail([...errors.values()].join(' / ') + '.' + hint);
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
