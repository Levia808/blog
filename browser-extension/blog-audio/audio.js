const audio = document.querySelector('audio');
const instance = crypto.randomUUID();
let track;
let next = [];
let serial = 0;
let queueOrigin;
let queueRevision = 0;

function state() {
  return {
    instance, serial: ++serial, track: track || null, paused: audio.paused, ended: audio.ended,
    duration: Number.isFinite(audio.duration) ? audio.duration : null, time: audio.currentTime,
    volume: audio.volume, muted: audio.muted, readyState: audio.readyState,
    error: audio.error ? audio.error.code : 0
  };
}

function play(song) {
  if (track?.id !== song.id || audio.error || audio.ended) audio.src = song.url;
  track = song;
  if (navigator.mediaSession && typeof MediaMetadata === 'function') {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({title: song.name, artist: song.artist, album: song.album,
        artwork: song.cover ? [{src: song.cover}] : []});
    } catch (_) {}
  }
  return audio.play();
}

audio.addEventListener('ended', async () => {
  const revision = queueRevision;
  let published;
  while (revision === queueRevision && next.length) {
    const song = next.shift();
    if (song.id.startsWith('library:')) {
      published ??= await fetch(queueOrigin + '/published-music.json', {
        cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(7000)
      }).then(response => response.ok ? response.json() : []).catch(() => []);
      if (revision !== queueRevision) return;
      if (!Array.isArray(published) || !published.some(item => item?.id === song.id && item.url === song.url)) continue;
    }
    play(song).catch(() => {});
    return;
  }
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message.target !== 'blog-audio') return;
  if (message.command === 'play') {
    ++queueRevision;
    queueOrigin = message.origin;
    next = message.next;
    play(message.track).then(() => reply({state: state()}), error => reply({error: error.name, state: state()}));
    return true;
  }
  if (message.command === 'pause') { ++queueRevision; audio.pause(); }
  if (message.command === 'seek' && Number.isFinite(audio.duration)) audio.currentTime = Math.min(audio.duration, Math.max(0, message.value));
  if (message.command === 'volume') audio.volume = Math.min(1, Math.max(0, message.value));
  if (message.command === 'mute') audio.muted = message.value;
  reply({state: state()});
});
