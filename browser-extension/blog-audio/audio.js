const audio = document.querySelector('audio');
const instance = crypto.randomUUID();
let track;
let next = [];
let serial = 0;

function state() {
  return {
    instance, serial: ++serial, track: track || null, paused: audio.paused, ended: audio.ended,
    duration: Number.isFinite(audio.duration) ? audio.duration : null, time: audio.currentTime,
    volume: audio.volume, muted: audio.muted, readyState: audio.readyState,
    error: audio.error ? audio.error.code : 0
  };
}

function play(song) {
  if (track?.id !== song.id || audio.error || audio.ended) {
    track = song;
    audio.src = song.url;
  }
  return audio.play();
}

audio.addEventListener('ended', () => {
  const song = next.shift();
  if (song) play(song).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message.target !== 'blog-audio') return;
  if (message.command === 'play') {
    next = message.next;
    play(message.track).then(() => reply({state: state()}), error => reply({error: error.name, state: state()}));
    return true;
  }
  if (message.command === 'pause') audio.pause();
  if (message.command === 'seek' && Number.isFinite(audio.duration)) audio.currentTime = Math.min(audio.duration, Math.max(0, message.value));
  if (message.command === 'volume') audio.volume = Math.min(1, Math.max(0, message.value));
  if (message.command === 'mute') audio.muted = message.value;
  reply({state: state()});
});
