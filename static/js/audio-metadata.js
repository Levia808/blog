import { parseBlob, selectCover } from '../vendor/music-metadata-13.0.5.js';

const maxCoverBytes = 12 * 1024 * 1024;

function imageType(bytes) {
  const starts = (...prefix) => prefix.every((byte, i) => bytes[i] === byte);
  const text = (...indices) => String.fromCharCode(...indices.map(i => bytes[i]));
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (starts(0x52, 0x49, 0x46, 0x46) && text(8, 9, 10, 11) === 'WEBP') return 'image/webp';
  if (text(4, 5, 6, 7) === 'ftyp' && /^(?:avif|avis)$/.test(text(8, 9, 10, 11))) return 'image/avif';
  if (starts(0x42, 0x4d)) return 'image/bmp';
  return '';
}

export async function makeCover(blob) {
  if (!blob.size || blob.size > maxCoverBytes) return null;
  // Embedded tags and some file pickers report no MIME type, or the wrong one.
  const type = imageType(new Uint8Array(await blob.slice(0, 12).arrayBuffer()));
  if (!type) return null;
  const url = URL.createObjectURL(blob.slice(0, blob.size, type));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) return null;
    const scale = Math.min(1, 384 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.84);
  } catch (_) {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function readPictures(pictures = []) {
  const preferred = selectCover(pictures);
  for (const picture of preferred ? [preferred, ...pictures.filter(p => p !== preferred)] : pictures) {
    if (!picture.data?.length || picture.data.length > maxCoverBytes) continue;
    const coverDataUrl = await makeCover(new Blob([picture.data]));
    if (coverDataUrl) return { coverDataUrl, coverStatus: 'found' };
  }
  return { coverDataUrl: null, coverStatus: pictures.length ? 'unreadable' : 'missing' };
}

export async function extractCover(file) {
  const { common } = await parseBlob(file.slice(0, file.size, file.type));
  return readPictures(common.picture);
}

export async function extract(file) {
  // Don't pass the original filename as a format hint or use it as metadata.
  const { common, format, native } = await parseBlob(file.slice(0, file.size, file.type), { duration: true });
  const clean = (value) => {
    if (typeof value !== 'string') return '';
    // Several encoders write UTF-8 to RIFF INFO, which has no encoding marker.
    if (format.container === 'WAVE' && native.exif && !Object.keys(native).some(key => key.startsWith('ID3')) && /^[\u0000-\u00ff]+$/.test(value)) {
      try { value = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(value, char => char.charCodeAt(0))); }
      catch (_) {}
    }
    return value.replaceAll('\0', '').trim();
  };
  return {
    title: clean(common.title),
    artist: clean(common.artist) || (common.artists || []).map(clean).filter(Boolean).join(' / '),
    album: clean(common.album),
    duration: Number.isFinite(format.duration) ? Math.max(0, Math.round(format.duration)) : 0,
    ...await readPictures(common.picture)
  };
}
