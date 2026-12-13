'use strict';
// Adapted from Malexion/Rhythm-Bot at 881ca62 (MediaQueue, YoutubePlugin and search).
// https://github.com/Malexion/Rhythm-Bot — MIT, see RHYTHM-BOT-LICENSE.

class MediaQueue extends Array {
  enqueue(item) {
    this.push(item);
  }
  dequeue(item) {
    if (!item) return this.shift();
    const index = this.indexOf(item);
    if (index >= 0) return this.splice(index, 1)[0];
  }
  clear() {
    this.length = 0;
  }
  shuffle() {
    for (let i = this.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this[i], this[j]] = [this[j], this[i]];
    }
  }
  move(from, to) {
    if (from !== to) this.splice(to, 0, this.splice(from, 1)[0]);
  }
}

function video(id, title) {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(id || '')) return null;
  return {
    kind: 'youtube',
    input: 'https://www.youtube.com/watch?v=' + id,
    title: String(title || 'YouTube · ' + id)
      .replace(/[\r\n]/g, ' ')
      .slice(0, 180),
  };
}

// yt-search doesn't take an AbortSignal. Never hold up the queue on a delayed search.
async function untilAbort(promise, signal) {
  signal.throwIfAborted();
  let cancel;
  const aborted = new Promise((_, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
  });
  try {
    return await Promise.race([promise, aborted]);
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

class YoutubePlugin {
  constructor(client, find) {
    this.client = client;
    this.find = find;
  }
  get yt() {
    return (this.client ??= new (require('@distube/ytdl-core').Ytdl)());
  }
  async search(query, signal) {
    signal.throwIfAborted();
    const find = this.find || require('yt-search');
    const { videos } = await untilAbort(find({ query, pages: 1 }), signal);
    return videos
      .map((item) => video(item.videoId, item.title))
      .filter(Boolean)
      .slice(0, 3);
  }
  async getPlaylist(url, limit, signal) {
    const list = await untilAbort(this.yt.getPlaylist(url, { limit, signal }), signal);
    return list.videos
      .slice(0, limit)
      .map((item) => video(item.id, item.title))
      .filter(Boolean);
  }
  async getDetails(track, signal) {
    if (track.query && !track.resolvedUrl) {
      const [first] = await this.search(track.query, signal);
      if (!first) throw new Error('No search results');
      track.resolvedUrl = first.input;
      track.title = first.title;
    }
    signal.throwIfAborted();
    const info = await untilAbort(this.yt.getInfo(track.resolvedUrl || track.input, { signal }), signal);
    const details = info.videoDetails;
    if (details.title) track.title = details.title.replace(/[\r\n]/g, ' ').slice(0, 180);
    track.duration = Number(details.lengthSeconds) || 0;
    return info;
  }
  async getStream(track, signal) {
    const info = await this.getDetails(track, signal);
    signal.throwIfAborted();
    const { Quality } = require('@distube/ytdl-core');
    return this.yt.download(info, {
      quality: Quality.HighestAudio,
      filter: { hasAudio: true, hasVideo: false },
      signal,
    });
  }
}
module.exports = { MediaQueue, YoutubePlugin, youtube: new YoutubePlugin(), video };
