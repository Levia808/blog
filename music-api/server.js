'use strict';

const http = require('http');
const { pipeline } = require('node:stream/promises');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { URL } = require('url');
const { timingSafeEqual } = require('crypto');

const PORT = Number(process.env.PORT || 4188);
const HOST = process.env.HOST || '0.0.0.0';
const CORS_ORIGIN = process.env.CORS_ORIGIN || 'https://l3via.cc.cd';
const CORS_ORIGINS = new Set(
  [CORS_ORIGIN, 'https://l3via.cc.cd', 'https://www.l3via.cc.cd', 'https://levia808.github.io', 'https://blog-go3.pages.dev']
    .flatMap((value) => String(value).split(','))
    .map((value) => value.trim())
    .filter(Boolean)
);
const ENV_COOKIE = process.env.NETEASE_COOKIE || '';
const PLAYER_ADMIN_TOKEN = process.env.PLAYER_ADMIN_TOKEN || '';
const XEAPI_PUBLIC_KEY_JSON = process.env.XEAPI_PUBLIC_KEY_JSON || '';
const COOKIE_FILE = process.env.NETEASE_COOKIE_FILE || process.env.MUSIC_API_COOKIE_FILE || path.join(__dirname, '.netease-session.json');
const XEAPI_PUBLIC_KEY_FILE = path.join(os.tmpdir(), 'xeapi_public_key');
const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 200;
const UPSTREAM_RETRIES = 2;
const PLAYLIST_CACHE_TTL_MS = 30 * 1000;
const PLAYLIST_STALE_TTL_MS = 5 * 60 * 1000;
const MAX_PLAYLIST_CACHE_ENTRIES = 64;
const SONG_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_SONG_COVER_BYTES = 128 * 1024;

let enhancedApi = null;
let enhancedStartupFailed = false;
const playlistCache = new Map();
const songCache = new Map();
const NETEASE_MUSIC_HOSTS = new Set(['music.163.com', 'www.music.163.com', 'y.music.163.com']);
const NETEASE_SHORT_HOSTS = new Set(['163cn.tv', 'www.163cn.tv']);
const NETEASE_HEADERS = { 'User-Agent': 'Mozilla/5.0', Referer: 'https://music.163.com/' };

function parseShareUrl(value) {
  let url;
  try { url = new URL(value); } catch (_) { return null; }
  return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && !url.port ? url : null;
}

function extractRelease(value) {
  const url = parseShareUrl(value);
  if (!url || !NETEASE_MUSIC_HOSTS.has(url.hostname)) return null;
  const link = url.pathname === '/' && url.hash.startsWith('#/')
    ? new URL('https://music.163.com' + url.hash.slice(1))
    : url;
  const match = link.pathname.match(/^\/(?:m\/)?(song|album)(?:\/(\d{1,16}))?\/?$/);
  const embed = link.pathname === '/outchain/player' && link.searchParams.get('type');
  const kind = match?.[1] || (embed === '2' ? 'song' : embed === '1' ? 'album' : '');
  const id = match?.[2] || link.searchParams.get('id');
  return kind && /^\d{1,16}$/.test(id || '') ? { kind, id } : null;
}

function extractNeteaseSongId(value) {
  const link = extractRelease(value);
  return link?.kind === 'song' ? link.id : '';
}

async function resolveShare(value) {
  const signal = AbortSignal.timeout(4000);
  for (let hop = 0; hop < 4; hop++) {
    const link = extractRelease(value);
    if (link) return link;
    const url = parseShareUrl(value);
    if (!url || !NETEASE_SHORT_HOSTS.has(url.hostname) || !/^\/[A-Za-z0-9_-]{1,64}\/?$/.test(url.pathname)) return '';
    // Follow only NetEase short links; extract the release ID without fetching the destination page.
    const endpoint = new URL('https://163cn.tv' + url.pathname);
    const response = await fetch(endpoint, { headers: NETEASE_HEADERS, redirect: 'manual', signal });
    if (response.body) await response.body.cancel();
    const location = response.headers.get('location');
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) return '';
    try { value = new URL(location, endpoint).href; } catch (_) { return ''; }
  }
  return '';
}

function responseHeaders(req) {
  const requestOrigin = String(req?.headers.origin || '');
  const headers = {
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Range',
    'Vary': 'Origin',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8'
  };
  if (CORS_ORIGINS.has('*')) {
    headers['Access-Control-Allow-Origin'] = '*';
  } else if (requestOrigin && CORS_ORIGINS.has(requestOrigin)) {
    headers['Access-Control-Allow-Origin'] = requestOrigin;
  }
  return headers;
}

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, responseHeaders(res.req));
  res.end(body);
}

function getEnhancedApi() {
  if (enhancedStartupFailed) throw new Error('NetEase account and enhanced playback are unavailable.');
  if (!enhancedApi) {
    enhancedApi = require('@neteasecloudmusicapienhanced/api');
  }
  return enhancedApi;
}

function requireAdmin(req, res) {
  const match = (req.headers.authorization || '').match(/^Bearer (.+)$/i);
  if (!PLAYER_ADMIN_TOKEN) {
    send(res, 503, { ok: false, error: 'Player administration is not configured.' });
    return false;
  }

  const provided = Buffer.from(match ? match[1] : '');
  const expected = Buffer.from(PLAYER_ADMIN_TOKEN);
  if (!match || provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    send(res, 401, { ok: false, error: 'Player administration authorization is required.' });
    return false;
  }
  return true;
}

function readSessionCookie() {
  if (ENV_COOKIE) return ENV_COOKIE;
  try {
    const payload = JSON.parse(fs.readFileSync(COOKIE_FILE, 'utf8'));
    return payload && typeof payload.cookie === 'string' ? payload.cookie : '';
  } catch (error) {
    return '';
  }
}

function writeSessionCookie(cookie) {
  const value = String(cookie || '').trim();
  if (!value) return;
  fs.mkdirSync(path.dirname(COOKIE_FILE), { recursive: true });
  fs.writeFileSync(COOKIE_FILE, JSON.stringify({
    cookie: value,
    updatedAt: new Date().toISOString()
  }, null, 2));
}

function clearSessionCookie() {
  if (ENV_COOKIE) return false;
  try {
    fs.rmSync(COOKIE_FILE, { force: true });
  } catch (error) {}
  return true;
}

function unwrapApiPayload(result) {
  if (result && typeof result === 'object' && result.body && typeof result.body === 'object') {
    return result.body;
  }
  return result || {};
}

async function callNetease(method, params = {}, options = {}) {
  const api = getEnhancedApi();
  const fn = api[method];
  if (typeof fn !== 'function') {
    throw new Error(`Netease API method is not available: ${method}`);
  }

  const payload = Object.assign({}, params);
  const cookie = options.cookie !== undefined ? options.cookie : readSessionCookie();
  if (!options.skipCookie && cookie) payload.cookie = cookie;
  let lastError;
  for (let attempt = 0; attempt <= UPSTREAM_RETRIES; attempt += 1) {
    try {
      const result = await fn(payload);
      return unwrapApiPayload(result);
    } catch (error) {
      lastError = error;
      if (attempt < UPSTREAM_RETRIES) {
        await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

function clampLimit(value) {
  const parsed = Number(value || DEFAULT_LIMIT);
  if (!Number.isFinite(parsed)) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(parsed)));
}

function normalizeLevel(value) {
  const level = String(value || 'exhigh').toLowerCase();
  return level === 'higher' ? 'exhigh' : level;
}

function levelBitrate(level) {
  if (level === 'standard') return 128000;
  if (level === 'lossless' || level === 'hires' || level === 'jymaster') return 999000;
  return 320000;
}

function mergeSongUrls(target, payload) {
  const data = Array.isArray(payload && payload.data) ? payload.data : [];
  const codes = {};
  data.forEach((item) => {
    const code = String(item && item.code !== undefined ? item.code : 'missing');
    codes[code] = (codes[code] || 0) + 1;
    if (item && item.id && item.url) target[item.id] = item.url;
  });
  return {
    rows: data.length,
    urls: data.filter((item) => item && item.id && item.url).length,
    responseCode: payload && payload.code,
    itemCodes: codes
  };
}

function hasAnonymousToken() {
  try {
    return Boolean(fs.readFileSync(path.join(os.tmpdir(), 'anonymous_token'), 'utf8').trim());
  } catch (error) {
    return false;
  }
}

function safeUpstreamError(error) {
  const status = Number(error && (error.status || error.statusCode));
  if (Number.isInteger(status) && status >= 400 && status <= 599) return `HTTP_${status}`;
  if (error && ['AbortError', 'TimeoutError', 'SyntaxError'].includes(error.name)) return error.name;
  return 'UPSTREAM_ERROR';
}

async function fetchLegacySongUrls(ids, bitrate, anonymous = false) {
  const endpoint = new URL('https://music.163.com/api/song/enhance/player/url');
  endpoint.searchParams.set('ids', `[${ids.join(',')}]`);
  endpoint.searchParams.set('br', String(bitrate));
  const headers = { ...NETEASE_HEADERS };
  if (!anonymous && global.cnIp) {
    headers['X-Real-IP'] = global.cnIp;
    headers['X-Forwarded-For'] = global.cnIp;
  }
  const response = await fetch(endpoint, {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(anonymous ? 6000 : 15000)
  });
  if (!response.ok) throw new Error(`Legacy Netease URL HTTP ${response.status}`);
  return response.json();
}

async function resolvePublicSongUrls(ids, level, urls, resolution, bitrates) {
  const triedBitrates = [];
  const remainingBitrates = [...new Set(bitrates.map(Number).filter((value) => Number.isFinite(value)))];

  for (const bitrate of remainingBitrates) {
    const missingIds = ids.filter((id) => !urls[id]);
    if (!missingIds.length) break;
    triedBitrates.push(bitrate);

    try {
      const fallbackPayload = await fetchLegacySongUrls(missingIds, bitrate);
      const before = Object.keys(urls).length;
      const response = mergeSongUrls(urls, fallbackPayload);
      resolution.responses.push({
        source: 'public',
        bitrate,
        ...response
      });
      resolution.public += Object.keys(urls).length - before;
    } catch (error) {
      resolution.responses.push({
        source: 'public',
        bitrate,
        error: safeUpstreamError(error)
      });
      console.warn(`Netease public URL fallback failed at ${bitrate} bps:`, error.message || error);
    }
  }

  return triedBitrates;
}

async function resolveSongUrls(ids, level) {
  const urls = {};
  const resolution = {
    requested: ids.length,
    enhanced: 0,
    standard: 0,
    alternate: 0,
    account: 0,
    public: 0,
    responses: []
  };
  const publicBitrates = [...new Set([levelBitrate(level), 128000])];
  const triedPublicBitrates = [];

  // Anonymous NetEase URL resolution is currently much slower and less
  // reliable than the public endpoint. Resolve one public batch first so the
  // player can receive a playable partial playlist instead of waiting for a
  // chain of 404 fallbacks that cannot improve the result for most public
  // playlists. Authenticated requests still use the richer resolution chain.
  if (!readSessionCookie()) {
    triedPublicBitrates.push(...await resolvePublicSongUrls(
      ids,
      level,
      urls,
      resolution,
      publicBitrates.slice(0, 1)
    ));
    if (Object.keys(urls).length) return { urls, resolution };
  }

  const primaryPayload = await callNetease('song_url_v1', {
    id: ids.join(','),
    level,
    randomCNIP: true
  });
  resolution.responses.push({
    source: 'enhanced',
    level,
    ...mergeSongUrls(urls, primaryPayload)
  });
  resolution.enhanced = Object.keys(urls).length;

  let missingIds = ids.filter((id) => !urls[id]);
  if (missingIds.length && level !== 'standard') {
    try {
      const fallbackPayload = await callNetease('song_url_v1', {
        id: missingIds.join(','),
        level: 'standard',
        randomCNIP: true
      });
      resolution.responses.push({
        source: 'enhanced',
        level: 'standard',
        ...mergeSongUrls(urls, fallbackPayload)
      });
      resolution.standard = Object.keys(urls).length - resolution.enhanced;
    } catch (error) {
      resolution.responses.push({ source: 'enhanced', level: 'standard', error: safeUpstreamError(error) });
      console.warn(`Netease standard URL fallback failed for ${missingIds.length} tracks:`, error.message || error);
    }
  }

  missingIds = ids.filter((id) => !urls[id]);
  for (const crypto of ['weapi', 'api']) {
    if (!missingIds.length) break;
    try {
      const fallbackPayload = await callNetease('song_url_v1', {
        id: missingIds.join(','),
        level,
        crypto,
        randomCNIP: true
      });
      resolution.responses.push({
        source: 'enhanced',
        protocol: crypto,
        ...mergeSongUrls(urls, fallbackPayload)
      });
      resolution.alternate = Object.keys(urls).length
        - resolution.enhanced
        - resolution.standard;
    } catch (error) {
      resolution.responses.push({
        source: 'enhanced',
        protocol: crypto,
        error: safeUpstreamError(error)
      });
      console.warn(`Netease ${crypto} URL fallback failed for ${missingIds.length} tracks:`, error.message || error);
    }
    missingIds = ids.filter((id) => !urls[id]);
  }

  if (missingIds.length) {
    try {
      const fallbackPayload = await callNetease('song_url', {
        id: missingIds.join(','),
        br: levelBitrate(level),
        randomCNIP: true
      });
      resolution.responses.push({
        source: 'account',
        bitrate: levelBitrate(level),
        ...mergeSongUrls(urls, fallbackPayload)
      });
      resolution.account = Object.keys(urls).length
        - resolution.enhanced
        - resolution.standard
        - resolution.alternate;
    } catch (error) {
      resolution.responses.push({ source: 'account', error: safeUpstreamError(error) });
      console.warn(`Netease authenticated URL fallback failed for ${missingIds.length} tracks:`, error.message || error);
    }
  }

  missingIds = ids.filter((id) => !urls[id]);
  if (missingIds.length) {
    const remainingBitrates = publicBitrates.filter((bitrate) => !triedPublicBitrates.includes(bitrate));
    await resolvePublicSongUrls(ids, level, urls, resolution, remainingBitrates);
  }

  return { urls, resolution };
}

function artistName(song) {
  const list = song.ar || song.artists || [];
  if (Array.isArray(list) && list.length) return list.map((item) => item.name).filter(Boolean).join(' / ');
  return song.artist?.name || song.artist || song.author || '';
}

function albumName(song) {
  return (song.al && song.al.name) || (song.album && song.album.name) || song.album || '';
}

function coverUrl(song) {
  return (song.al && song.al.picUrl) || (song.album && song.album.picUrl) || song.cover || song.picUrl || song.pic || '';
}

async function fetchSongCover(value, { forRecord = false } = {}) {
  const url = parseShareUrl(value);
  if (!url || !/^p\d{1,2}\.music\.126\.net$/.test(url.hostname)) return '';
  url.protocol = 'https:';
  if (!forRecord) return readCoverImage(url, 256);

  // The same artwork path is served by multiple NetEase nodes. Keep 720px unless both fail.
  const primary = url.hostname;
  const alternate = primary === 'p1.music.126.net' ? 'p2.music.126.net' : 'p1.music.126.net';
  for (const [host, size, timeout] of [[primary, 720, 4000], [alternate, 720, 6500], [primary, 600, 4000]]) {
    url.hostname = host;
    const cover = await readCoverImage(url, size, { forRecord, timeout });
    if (cover) return cover;
  }
  return '';
}

async function readCoverImage(url, size, { forRecord = false, timeout = 4000 } = {}) {
  const maxBytes = forRecord ? 2 * 1024 * 1024 : MAX_SONG_COVER_BYTES;
  url.searchParams.set('param', size + 'y' + size);
  try {
    const image = await fetch(url, {
      headers: { ...NETEASE_HEADERS, Accept: 'image/jpeg,image/png,image/webp' },
      redirect: 'error',
      signal: AbortSignal.timeout(timeout)
    });
    const type = (image.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase().replace(/^image\/jpg$/, 'image/jpeg');
    if (!image.ok || !['image/jpeg', 'image/png', 'image/webp'].includes(type)
      || Number(image.headers.get('content-length')) > maxBytes) {
      await image.body?.cancel();
      return '';
    }

    const chunks = [];
    let length = 0;
    for await (const chunk of image.body) {
      length += chunk.byteLength;
      if (length > maxBytes) return '';
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks, length);
    // NetEase sometimes labels PNG artwork as image/jpg. Only record imports correct the label.
    const detected = bytes.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'image/jpeg'
      : bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png'
      : bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : '';
    if (!detected || (!forRecord && detected !== type)) return '';
    return 'data:' + detected + ';base64,' + bytes.toString('base64');
  } catch (_) {
    return '';
  }
}

function normalizeSong(song, urlMap, index) {
  const id = song.id || song.songId;
  return {
    id,
    name: song.name || song.title || `Track ${index + 1}`,
    artist: artistName(song) || 'Unknown Artist',
    album: albumName(song),
    cover: coverUrl(song),
    url: urlMap[id] ? String(urlMap[id]).replace(/^http:/i, 'https:') : ''
  };
}

async function handleStatus(req, res) {
  const cookie = readSessionCookie();
  const payload = {
    ok: true,
    adapter: '@neteasecloudmusicapienhanced/api',
    loginSupported: !enhancedStartupFailed,
    hasCookie: Boolean(cookie),
    hasAnonymousToken: hasAnonymousToken(),
    buildCommit: process.env.RENDER_GIT_COMMIT || null
  };

  if (!cookie) {
    send(res, 200, payload);
    return;
  }

  try {
    const status = await callNetease('login_status');
    payload.loginStatus = status;
    payload.loggedIn = Boolean(status && status.data && status.data.account);
  } catch (error) {
    payload.loggedIn = false;
    payload.loginError = error.message;
  }
  send(res, 200, payload);
}

async function handleQrLogin(req, res) {
  const keyPayload = await callNetease('login_qr_key', {
    timestamp: Date.now()
  }, { skipCookie: true });
  const key = keyPayload && keyPayload.data && keyPayload.data.unikey;
  if (!key) throw new Error('Netease QR key was not returned.');

  const qrPayload = await callNetease('login_qr_create', {
    key,
    qrimg: true,
    timestamp: Date.now()
  }, { skipCookie: true });

  send(res, 200, {
    ok: true,
    key,
    qrurl: qrPayload && qrPayload.data && qrPayload.data.qrurl,
    qrimg: qrPayload && qrPayload.data && qrPayload.data.qrimg
  });
}

async function handleQrCheck(req, res, url) {
  const key = url.searchParams.get('key');
  if (!key) {
    send(res, 400, { ok: false, error: 'QR key is required.' });
    return;
  }

  const payload = await callNetease('login_qr_check', {
    key,
    timestamp: Date.now(),
    noCookie: true
  }, { skipCookie: true });

  if (payload && payload.code === 803 && payload.cookie) {
    writeSessionCookie(payload.cookie);
  }

  send(res, 200, {
    ok: true,
    code: payload && payload.code,
    message: payload && payload.message,
    loggedIn: Boolean(payload && payload.code === 803),
    hasCookie: Boolean(readSessionCookie())
  });
}

async function handleLogout(req, res) {
  try {
    await callNetease('logout');
  } catch (error) {}
  const cleared = clearSessionCookie();
  send(res, 200, {
    ok: true,
    cleared,
    hasCookie: Boolean(readSessionCookie())
  });
}

async function handlePlaylist(req, res, url) {
  const id = url.searchParams.get('id');
  if (!id || !/^\d+$/.test(id)) {
    send(res, 400, { ok: false, error: 'A numeric playlist id is required.' });
    return;
  }

  const limit = clampLimit(url.searchParams.get('limit'));
  const level = normalizeLevel(url.searchParams.get('level'));
  const cacheKey = `${id}:${limit}:${level}`;
  const cached = playlistCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    send(res, 200, cached.payload);
    return;
  }

  try {
    const songsPayload = await callNetease('playlist_track_all', { id, limit });
    const songs = Array.isArray(songsPayload.songs) ? songsPayload.songs : [];
    const ids = songs.map((song) => song.id).filter(Boolean);

    const urls = {};
    let resolution = { requested: 0, enhanced: 0, standard: 0, alternate: 0, account: 0, public: 0, responses: [] };
    if (ids.length) {
      const result = await resolveSongUrls(ids, level);
      Object.assign(urls, result.urls);
      resolution = result.resolution;
    }

    const allTracks = songs.map((song, index) => normalizeSong(song, urls, index));
    const tracks = allTracks.filter((track) => track.url);
    const payload = {
      ok: true,
      adapter: '@neteasecloudmusicapienhanced/api',
      playlist: {
        id,
        name: songsPayload.playlist && songsPayload.playlist.name || '',
        cover: songsPayload.playlist && songsPayload.playlist.coverImgUrl || ''
      },
      total: allTracks.length,
      playable: tracks.length,
      resolution,
      skipped: allTracks.filter((track) => !track.url).map((track) => ({
        id: track.id,
        name: track.name,
        artist: track.artist
      })),
      tracks
    };
    playlistCache.set(cacheKey, {
      expiresAt: Date.now() + PLAYLIST_CACHE_TTL_MS,
      staleUntil: Date.now() + PLAYLIST_STALE_TTL_MS,
      payload
    });
    while (playlistCache.size > MAX_PLAYLIST_CACHE_ENTRIES) {
      playlistCache.delete(playlistCache.keys().next().value);
    }
    send(res, 200, payload);
  } catch (error) {
    if (cached && cached.staleUntil > Date.now()) {
      send(res, 200, cached.payload);
      return;
    }
    throw error;
  }
}

async function readSong(id) {
  const endpoint = new URL('https://music.163.com/api/song/detail/');
  endpoint.search = new URLSearchParams({ id, ids: `[${id}]` });
  const detail = await readDetail(endpoint);
  return detail.songs?.find(item => String(item.id) === id);
}

async function readDetail(endpoint) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(endpoint, { headers: NETEASE_HEADERS, signal: AbortSignal.timeout(6000), redirect: 'error' });
      if (!response.ok) throw new Error('网易云暂时无法提供资料，请稍后重试。');
      const detail = await response.json();
      if (detail.code !== 200) throw new Error('网易云暂时无法提供资料，请稍后重试。');
      return detail;
    } catch (error) {
      if (attempt === 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
}

function releaseTrack(song) {
  return {
    id: String(song.id), name: song.name, artist: artistName(song),
    seconds: Math.max(0, Math.round(Number(song.dt || song.duration || 0) / 1000))
  };
}

async function handleRecord(req, res, url) {
  const value = url.searchParams.get('url');
  const share = value ? await resolveShare(value) : { kind: 'song', id: url.searchParams.get('id') };
  if (!share || !/^\d{1,16}$/.test(share.id || '')) {
    return send(res, 400, { ok: false, error: '请粘贴网易云专辑或单曲链接。' });
  }
  const { kind, id } = share;
  let album, songs;
  if (kind === 'album') {
    const result = await readDetail(new URL('https://music.163.com/api/v1/album/' + id));
    album = result.album;
    songs = result.songs || album?.songs;
    if (String(album?.id) !== id || !songs?.length || album.size > songs.length) {
      return send(res, 404, { ok: false, error: '未能获取完整专辑，请稍后重试。' });
    }
  } else {
    const song = await readSong(id);
    if (!song) return send(res, 404, { ok: false, error: '未找到这首单曲。' });
    album = song.album || song.al;
    songs = [song];
  }
  const single = kind === 'song';
  const cover = await fetchSongCover(album?.picUrl || coverUrl(songs[0]), { forRecord: true });
  if (!cover) return send(res, 502, { ok: false, error: '未能读取专辑封面，请稍后重试。' });
  const published = album?.publishTime || songs[0].publishTime;
  const year = published && new Date(Number(published) + 8 * 3600000).getUTCFullYear();
  const record = {
    kind: single ? 'single' : 'album', id: String(album?.id || ''),
    title: single ? songs[0].name : album.name,
    artist: single ? artistName(songs[0]) : artistName(album) || artistName(songs[0]),
    year: year || null, cover, tracks: songs.map(releaseTrack)
  };
  send(res, 200, { ok: true, record });
}

// Only public selections may use this stream. No caller-supplied media URL or account cookie.
let publicTracks;
async function publishedTracks() {
  if (publicTracks && publicTracks.expires > Date.now()) return publicTracks.ids;
  const response = await fetch('https://raw.githubusercontent.com/Levia808/blog/main/data/perception.json', {
    redirect: 'error', signal: AbortSignal.timeout(6000)
  });
  if (!response.ok) throw new Error('唱片清单暂不可用。');
  const catalog = await response.json();
  const ids = new Set(catalog.albums.filter(a => !a.hidden).flatMap(a => a.tracks.map(t => String(t.id))));
  publicTracks = { ids, expires: Date.now() + 120000 };
  return ids;
}

// Keep the same encoding for seeks. Only the short-lived upstream URL is cached.
const previewSources = new Map();
async function previewStream(id, headers, signal) {
  const cached = previewSources.get(id);
  const seek = headers.Range && !headers.Range.startsWith('bytes=0-');
  const candidates = cached && cached.expires > Date.now() ? [cached] : [];
  const rates = cached && seek ? [cached.bitrate] : [999000, 320000, 128000];
  for (const bitrate of rates) candidates.push({ bitrate });
  let unavailable = 'NO_SOURCE';
  for (const candidate of candidates) {
    if (signal.aborted) return;
    try {
      let { source, bitrate } = candidate;
      if (!source) {
        // Use the same public resolver as the floating player, without a login session.
        const result = await fetchLegacySongUrls([id], bitrate);
        const track = result.data?.find(t => String(t.id) === id && (!t.code || t.code === 200));
        if (result.code !== 200 && !track) unavailable = 'METADATA_UNAVAILABLE';
        source = parseShareUrl(track?.url);
        if (!source || !/^[a-z0-9-]+\.music\.126\.net$/.test(source.hostname)) continue;
        source.protocol = 'https:';
        bitrate = Number(track.br) || bitrate;
        if (seek && cached && cached.bitrate !== bitrate) return;
      }
      const timeout = new AbortController();
      const timer = setTimeout(() => timeout.abort(), 7000);
      let response;
      try {
        response = await fetch(source, {headers, redirect:'error', signal:AbortSignal.any([signal, timeout.signal])});
      } finally { clearTimeout(timer); }
      if (response.status === 416) {
        await response.body?.cancel();
        return response;
      }
      const mime = response.headers.get('content-type') || '';
      if (![200, 206].includes(response.status) || !response.body || !/^audio\/(mpeg|mp3|aac|mp4|flac|x-flac|ogg)\b/i.test(mime)) {
        unavailable = response.ok ? 'AUDIO_TYPE' : 'AUDIO_HTTP_' + response.status;
        await response.body?.cancel();
        continue;
      }
      if (!candidate.source) {
        previewSources.set(id, { source, bitrate, expires: Date.now() + 300000 });
        if (previewSources.size > 256) previewSources.delete(previewSources.keys().next().value);
      }
      return response;
    } catch (err) {
      unavailable = safeUpstreamError(err);
    }
  }
  return { unavailable };
}

async function handlePreview(req, res, url) {
  const id = url.searchParams.get('id');
  if (!/^\d{1,16}$/.test(id || '') || !(await publishedTracks()).has(id)) {
    return send(res, 404, { ok: false, error: '未找到公开曲目。' });
  }
  const headers = { ...NETEASE_HEADERS };
  if (req.headers.range) {
    if (!/^bytes=(?:\d{1,12}-\d{0,12}|-\d{1,12})$/.test(req.headers.range)) {
      return send(res, 416, { ok: false, error: '不支持的音频范围。' });
    }
    headers.Range = req.headers.range;
  }
  const abort = new AbortController();
  res.once('close', () => abort.abort());
  if (res.destroyed) return;
  const stream = await previewStream(id, headers, abort.signal);
  if (res.destroyed) return;
  if (stream?.unavailable) {
    return send(res, stream.unavailable === 'NO_SOURCE' ? 404 : 502, {
      ok: false, error: '暂无公开试听音源。', reason: stream.unavailable
    });
  }
  if (!stream || stream.status === 416) return send(res, 416, { ok: false, error: '请重新开始播放。' });
  const type = stream.headers.get('content-type');
  const out = { ...responseHeaders(req), 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' };
  for (const key of ['content-length', 'content-range', 'accept-ranges']) {
    if (stream.headers.has(key)) out[key] = stream.headers.get(key);
  }
  res.writeHead(stream.status, out);
  await pipeline(stream.body, res);
}

async function handleSong(req, res, url) {
  const sourceUrl = url.searchParams.get('url');
  const share = sourceUrl && await resolveShare(sourceUrl);
  const id = sourceUrl ? share?.kind === 'song' && share.id : url.searchParams.get('id');
  if (!id || !/^\d{1,16}$/.test(id)) {
    send(res, 400, { ok: false, error: 'A numeric NetEase song id is required.' });
    return;
  }
  const cached = songCache.get(id);
  if (cached && cached.expiresAt > Date.now()) {
    send(res, 200, cached.payload);
    return;
  }
  const song = await readSong(id);
  if (!song) {
    send(res, 404, { ok: false, error: 'NetEase song was not found.' });
    return;
  }
  const cover = await fetchSongCover(coverUrl(song));
  const track = normalizeSong(song, {}, 0);
  track.cover = cover;
  const payload = { ok: true, track };
  songCache.set(id, { expiresAt: Date.now() + SONG_CACHE_TTL_MS, payload });
  if (songCache.size > 256) songCache.delete(songCache.keys().next().value);
  send(res, 200, payload);
}

// Opt-in only on a host with private persistent storage and the journal dependencies.
const journal = process.env.JOURNAL_ENABLED === 'yes' ? require('./journal/service.cjs') : null;
const editorial = journal && journal.create(journal.configuration(process.env));
// The free Render instance handles admin searches only. Never give it GitHub write access.
let filmHandler;
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/journal/')) {
    if (editorial) return editorial.handle(req, res);
    if (process.env.JOURNAL_TMDB_TOKEN || process.env.JOURNAL_TMDB_API_KEY) {
      try {
        filmHandler ||= require('./journal/pages.cjs').pages(process.env);
        return filmHandler(req, res);
      } catch (error) {
        console.error('Film service initialization failed:', error.code || error.name);
        res.writeHead(503, { 'Cache-Control': 'no-store' });
        return res.end();
      }
    }
    res.writeHead(404);
    return res.end();
  }
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  if (req.method === 'OPTIONS') {
    send(res, 204, {});
    return;
  }
  if (req.method !== 'GET') {
    send(res, 405, { ok: false, error: 'Method not allowed.' });
    return;
  }

  const routes = {
    '/api/netease/status': () => handleStatus(req, res),
    '/api/netease/login/qr': () => requireAdmin(req, res) && handleQrLogin(req, res),
    '/api/netease/login/check': () => requireAdmin(req, res) && handleQrCheck(req, res, url),
    '/api/netease/logout': () => requireAdmin(req, res) && handleLogout(req, res),
    '/api/netease/playlist': () => handlePlaylist(req, res, url),
    '/api/netease/preview': () => handlePreview(req, res, url),
    '/api/netease/record': () => handleRecord(req, res, url),
    '/api/netease/song': () => handleSong(req, res, url)
  };

  const route = routes[url.pathname];
  if (!route) {
    send(res, 404, { ok: false, error: 'Not found.' });
    return;
  }

  Promise.resolve()
    .then(route)
    .catch((error) => {
      if (!res.headersSent) {
        send(res, 502, { ok: false, error: error.message || String(error) });
      }
    });
});

if (require.main === module) {
  async function initializeEnhancedApi() {
    const anonymousTokenFile = path.join(os.tmpdir(), 'anonymous_token');
    if (!fs.existsSync(anonymousTokenFile)) fs.writeFileSync(anonymousTokenFile, '', 'utf8');

    const apiRoot = '@neteasecloudmusicapienhanced/api';
    if (XEAPI_PUBLIC_KEY_JSON) {
      const initialKey = JSON.parse(XEAPI_PUBLIC_KEY_JSON);
      if (!initialKey || typeof initialKey.sk !== 'string' || !initialKey.sk) {
        throw new Error('XEAPI_PUBLIC_KEY_JSON must contain a valid key state.');
      }
      fs.writeFileSync(XEAPI_PUBLIC_KEY_FILE, JSON.stringify(initialKey), 'utf8');
    } else if (!fs.existsSync(XEAPI_PUBLIC_KEY_FILE)) {
      const { getXeapiPublicKey } = require(`${apiRoot}/util/xeapiKey`);
      const initialKey = await getXeapiPublicKey({}, '');
      fs.writeFileSync(XEAPI_PUBLIC_KEY_FILE, JSON.stringify(initialKey), 'utf8');
    }
    const generateConfig = require(`${apiRoot}/generateConfig`);
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await generateConfig();
      if (fs.readFileSync(anonymousTokenFile, 'utf8').trim()) break;
      if (attempt < 3) {
        console.warn(`Netease anonymous session initialization failed (attempt ${attempt}/3); retrying.`);
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
    if (!fs.existsSync(XEAPI_PUBLIC_KEY_FILE)) {
      throw new Error('Netease API initialization did not produce its xeapi public key.');
    }
    JSON.parse(fs.readFileSync(XEAPI_PUBLIC_KEY_FILE, 'utf8'));
    const anonymousToken = fs.readFileSync(anonymousTokenFile, 'utf8').trim();
    if (!anonymousToken) {
      console.warn('Netease anonymous session is unavailable; starting with limited API access.');
    }

    // The API caches the anonymous token when its request module is loaded.
    delete require.cache[require.resolve(`${apiRoot}/util/request`)];
    delete require.cache[require.resolve(`${apiRoot}/main`)];

  }

  initializeEnhancedApi().catch((error) => {
    enhancedStartupFailed = true;
    console.warn('NetEase enhanced initialization failed; public song links remain available:', error.message || error);
  }).then(() => {
    server.listen(PORT, HOST, () => {
      console.log(`Music API listening on http://${HOST}:${PORT}`);
    });
  });
}

module.exports = {
  server,
  readSessionCookie,
  callNetease,
  extractNeteaseSongId
};
