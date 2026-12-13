'use strict';
// Public Audius catalog. Only use the track id, never play a URL from search metadata.
const api = 'https://api.audius.co/v1/tracks/';
const validId = (id) => typeof id === 'string' && /^[A-Za-z0-9]{4,18}$/.test(id);

async function search(query, request, signal) {
  const url = new URL(api + 'search');
  url.searchParams.set('query', query);
  url.searchParams.set('limit', '15');
  const response = await request(url, { signal, redirect: 'error' });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('HTTP Error ' + response.status);
  }
  const { data } = await response.json();
  if (!Array.isArray(data)) throw new Error('Invalid catalog response');
  return data
    .filter(
      (t) =>
        validId(t?.id) &&
        t.is_streamable === true &&
        !t.is_stream_gated &&
        !t.stream_conditions &&
        !t.is_unlisted &&
        !t.is_delete &&
        t.is_available !== false &&
        !t.is_premium &&
        typeof t.title === 'string',
    )
    .map((t) => ({
      input: t.id,
      title: t.title,
      uploader: t.user?.name,
      duration: t.duration,
    }));
}

async function stream(id, request, signal) {
  if (!validId(id)) throw new Error('Invalid track');
  let url = new URL(api + id + '/stream');
  for (let i = 0; i < 4; i++) {
    if (
      url.protocol !== 'https:' ||
      url.port ||
      url.username ||
      url.password ||
      !(
        url.hostname === 'api.audius.co' ||
        url.hostname === 'creatornode.audius.co' ||
        /^validator\.[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(url.hostname)
      )
    )
      throw new Error('Invalid stream location');
    const response = await request(url, { signal, redirect: 'manual' });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const next = response.headers.get('location');
      if (!next) throw new Error('Missing stream');
      url = new URL(next, url);
      continue;
    }
    if (
      !response.ok ||
      !response.body ||
      !/^(audio\/(mpeg|mp3)|application\/octet-stream)\b/i.test(
        response.headers.get('content-type') || '',
      )
    ) {
      await response.body?.cancel();
      throw new Error('HTTP Error ' + response.status);
    }
    return response.body;
  }
  throw new Error('Too many redirects');
}
module.exports = { search, stream };
