export async function digest(bytes, algorithm = 'SHA-256') {
  const hash = await crypto.subtle.digest(algorithm, bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function audioExtension(bytes, fallback) {
  const text = String.fromCharCode(...new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength)));
  if (text.startsWith('ID3')) return 'mp3';
  if (text.startsWith('fLaC')) return 'flac';
  if (text.startsWith('OggS')) return 'ogg';
  if (text.slice(4, 8) === 'ftyp') return 'm4a';
  if (text.startsWith('RIFF') && text.slice(8) === 'WAVE') return 'wav';
  const prefix = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  return prefix[0] === 255 && (prefix[1] & 224) === 224 ? 'mp3' : fallback;
}

export async function remoteDigest(url, size) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('无法安全读取原音频。');
  const response = await fetch(parsed, { credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000) });
  if (!response.ok || !response.body) throw new Error('无法读取旧音频以完成查重，请稍后重试。');
  const reader = response.body.getReader();
  const bytes = new Uint8Array(size);
  let offset = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.length > size) { await reader.cancel(); return ''; }
      bytes.set(value, offset);
      offset += value.length;
    }
  } finally { reader.releaseLock(); }
  return offset === size ? digest(bytes) : '';
}

export async function findDuplicate(candidates, storagePath, bytes, hash, getGitBlobs) {
  const known = candidates.find(track => track.storage_path === storagePath);
  if (known || !candidates.length) return known;
  const gitBlobs = getGitBlobs ? await getGitBlobs() : new Map();
  let gitHash, unreadable;
  for (const track of candidates) {
    if (gitBlobs.has(track.audio_url)) {
      // Git names blobs by hashing the header and bytes; this also works before Pages has deployed the file.
      gitHash ||= await digest(await new Blob(['blob ' + bytes.byteLength + '\0', bytes]).arrayBuffer(), 'SHA-1');
      if (gitBlobs.get(track.audio_url) === gitHash) return track;
    } else {
      try { if (await remoteDigest(track.audio_url, bytes.byteLength) === hash) return track; }
      catch (error) { unreadable = error; }
    }
  }
  if (unreadable) throw unreadable;
}

export async function publishTrack(track, { ensurePlayable, readPublication, toManifest, writePublication }) {
  await ensurePlayable(track);
  const entry = await readPublication(track);
  await writePublication(track, entry, toManifest(track));
  return entry;
}
