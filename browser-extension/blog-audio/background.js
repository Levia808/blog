const OFFSCREEN_URL = chrome.runtime.getURL('audio.html');
const ORIGINS = new Set(['https://l3via.cc.cd', 'https://blog-go3.pages.dev']);
let creating;

function allowedUrl(value, media = false) {
  if (typeof value !== 'string' || value.length > 4096) return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    if (media && !/^m\d+(?:c)?\.music\.126\.net$/.test(url.hostname)
      && !(url.hostname === 'www.soundhelix.com' && /^\/examples\/mp3\/SoundHelix-Song-\d+\.mp3$/.test(url.pathname))) return '';
    return url.href;
  } catch {
    return '';
  }
}

function normalizeTrack(value) {
  const url = allowedUrl(value?.url, true);
  if (!url) return null;
  return {
    id: typeof value.id === 'string' ? value.id.slice(0, 4096) || url : url,
    name: typeof value.name === 'string' ? value.name.slice(0, 200) : '',
    artist: typeof value.artist === 'string' ? value.artist.slice(0, 200) : '',
    cover: allowedUrl(value.cover),
    url
  };
}

async function relay(request) {
  const contexts = await chrome.runtime.getContexts({contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [OFFSCREEN_URL]});
  if (!contexts.length) {
    if (request.command !== 'play') return {state: null};
    creating ??= chrome.offscreen.createDocument({
      url: 'audio.html', reasons: ['AUDIO_PLAYBACK'],
      justification: 'Keep the music playing while the blog reloads or navigates.'
    }).finally(() => { creating = undefined; });
    await creating;
  }
  return chrome.runtime.sendMessage({...request, target: 'blog-audio'});
}

chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
  if (sender.frameId !== 0 || !ORIGINS.has(sender.origin) || message?.channel !== 'levia-blog-audio-v1') return;
  const {command, value} = message;
  let request = {command};
  if (command === 'play') {
    const track = normalizeTrack(value?.track);
    if (!track) {
      reply({error: 'Unsupported audio source'});
      return;
    }
    const next = Array.isArray(value.next) ? value.next.slice(0, 200).map(normalizeTrack).filter(Boolean) : [];
    request = {command, track, next};
  } else if ((command === 'seek' || command === 'volume') && Number.isFinite(value)) {
    request.value = value;
  } else if (command === 'mute' && typeof value === 'boolean') {
    request.value = value;
  } else if (command !== 'state' && command !== 'pause') {
    return;
  }
  relay(request).then(reply, () => reply({error: 'Background audio unavailable'}));
  return true;
});
