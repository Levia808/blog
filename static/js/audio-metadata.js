import { parseBlob, selectCover } from '../vendor/music-metadata-13.0.5.js';

const imageType = /^image\/(jpeg|png|webp|gif|avif|bmp)$/i;

export async function makeCover(blob) {
  if (!imageType.test(blob.type) || !blob.size || blob.size > 12 * 1024 * 1024) return null;
  const url = URL.createObjectURL(blob);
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
  const pictures = (common.picture || []).filter(p => imageType.test(p.format || '') && p.data.length <= 12 * 1024 * 1024);
  const picture = selectCover(pictures);
  return {
    title: clean(common.title),
    artist: clean(common.artist) || (common.artists || []).map(clean).filter(Boolean).join(' / '),
    album: clean(common.album),
    duration: Number.isFinite(format.duration) ? Math.max(0, Math.round(format.duration)) : 0,
    coverDataUrl: picture ? await makeCover(new Blob([picture.data], { type: picture.format })) : null
  };
}
