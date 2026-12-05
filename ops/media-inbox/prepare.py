"""Create a bounded, metadata-stripped public copy. Originals are never modified."""
import io
import json
import math
from pathlib import Path
import re
import subprocess
import tempfile

from PIL import Image, ImageCms, ImageOps

LIMIT = 25 * 1024 * 1024
PICTURES = {'.jpeg', '.jpg', '.png', '.webp', '.gif', '.bmp'}
VIDEO = {'.mp4', '.mov', '.webm'}
INPUT = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska,webm,mp3,flac,wav,ogg,aac']
Image.MAX_IMAGE_PIXELS = 45_000_000


def inspect(path):
    return json.loads(subprocess.check_output([
        '/usr/bin/ffprobe', '-v', 'error', *INPUT, '-show_streams', '-show_format', '-of', 'json', str(path)
    ], stderr=subprocess.DEVNULL, timeout=20))


def transcode(src, dst, options):
    subprocess.run([
        '/usr/bin/ffmpeg', '-nostdin', '-v', 'error', '-y', '-filter_threads', '1',
        '-threads', '2', *INPUT, '-i', str(src), *options, '-map_metadata', '-1',
        '-map_metadata:s', '-1', '-map_chapters', '-1', '-threads', '2', '-fs', str(LIMIT), str(dst)
    ], check=True, stderr=subprocess.DEVNULL, timeout=150)


def image(src, dst):
    with src.open('rb') as f:
        header = f.read(1024 * 1024)
    if re.search(rb'gain.?map|hdrgm|21496-1', header, re.I) or header.startswith(b'\x89PNG\r\n\x1a\n') and header[24:25] == b'\x10':
        raise ValueError('检测到 HDR 或高位深图片，已保留原件，暂不自动转换。')
    with Image.open(src, formats=['JPEG', 'PNG', 'WEBP', 'GIF', 'BMP']) as im:
        if im.width * im.height > Image.MAX_IMAGE_PIXELS or getattr(im, 'is_animated', False):
            raise ValueError('图片尺寸过大或含动画，原件仍可下载。')
        corrected = ImageOps.exif_transpose(im)
        corrected.thumbnail((1920, 1920))
        alpha = corrected.convert('RGBA').getchannel('A') if 'A' in corrected.getbands() or 'transparency' in corrected.info else None
        rgb = corrected.convert('RGB')
        if im.info.get('icc_profile'):
            try:
                rgb = ImageCms.profileToProfile(corrected if corrected.mode == 'CMYK' else rgb, io.BytesIO(im.info['icc_profile']), ImageCms.createProfile('sRGB'), outputMode='RGB')
            except ImageCms.PyCMSError as error:
                raise ValueError('无法确认图片色彩配置；原件保持私有。') from error
        if alpha is not None:
            rgb.putalpha(alpha)
        rgb.save(dst, 'WEBP', quality=83, method=4)


def av(src, dst, is_video):
    data = inspect(src)
    duration = float(data['format'].get('duration') or 0)
    if not math.isfinite(duration) or not 0 < duration <= (300 if is_video else 1200):
        raise ValueError('视频需在 5 分钟内，音频需在 20 分钟内；原件仍可下载。')
    streams = data['streams']
    if not is_video:
        transcode(src, dst, ['-map', '0:a:0', '-vn', '-c:a', 'libmp3lame', '-b:a', '160k', '-ac', '2'])
        return duration, False
    stream = next((s for s in streams if s['codec_type'] == 'video' and not s.get('disposition', {}).get('attached_pic')), None)
    if not stream or not 0 < stream['width'] * stream['height'] <= 4096 * 2304:
        raise ValueError('无法处理此视频尺寸，原件仍可下载。')
    HDR_TRANSFER = {'smpte2084', 'arib-std-b67'}
    transfer = stream.get('color_transfer')
    fmt = stream.get('pix_fmt', '')
    side = stream.get('side_data_list', [])
    hdr = transfer in HDR_TRANSFER
    special = any('dovi' in s.get('side_data_type', '').lower() or 'dolby' in s.get('side_data_type', '').lower() for s in side)
    opts = ['-map', '0:' + str(stream['index']), '-map', '0:a:0?', '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-movflags', '+faststart']
    if special or hdr:
        # Keep the HDR video bitstream intact; do not discard dynamic or mastering metadata to meet the cap.
        if stream['codec_name'] != 'hevc' or src.stat().st_size > LIMIT or max(stream['width'], stream['height']) > 2560:
            raise ValueError('HDR 原件超出发布尺寸或体积；已保留原片，不会自动转为 SDR。')
        transcode(src, dst, [*opts, '-c:v', 'copy', '-tag:v', 'hvc1'])
        out = next(s for s in inspect(dst)['streams'] if s['codec_type'] == 'video')
        if any(out.get(k) != stream.get(k) for k in ('pix_fmt','color_transfer','color_primaries','color_space')) or any(s not in out.get('side_data_list', []) for s in side if 'display matrix' not in s.get('side_data_type', '').lower()):
            raise ValueError('无法确认 HDR 信息完整，原件保持私有。')
    else:
        if fmt not in {'yuv420p', 'yuvj420p', 'yuv422p', 'yuvj422p', 'yuv444p', 'yuvj444p', 'nv12'} or stream.get('color_primaries') == 'bt2020':
            raise ValueError('无法确认色彩格式，原件保持私有。')
        kbps = min(2600, int((LIMIT * 8 * .92 / duration) // 1000) - 96)
        transcode(src, dst, [*opts, '-vf', 'scale=1280:1280:force_original_aspect_ratio=decrease:force_divisible_by=2',
                  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-maxrate', f'{kbps}k',
                  '-bufsize', f'{2 * kbps}k', '-pix_fmt', 'yuv420p'])
    return duration, hdr or special


def prepare(src: Path, dest: Path):
    ext = src.suffix.lower()
    if ext in {'.heic', '.heif', '.avif'}:
        raise ValueError('这个格式只保留原件，以免丢失 HDR 信息。可上传一份 SDR JPEG 或 PNG 用于公开展示。')
    photo, video = ext in PICTURES, ext in VIDEO
    extension = '.webp' if photo else '.mp4' if video else '.mp3'
    with tempfile.TemporaryDirectory(dir=dest.parent, prefix='.prepare-') as tmp:
        item = Path(tmp) / ('copy' + extension)
        if photo:
            image(src, item)
            hdr = False
        else:
            duration, hdr = av(src, item, video)
            actual = float(inspect(item)['format'].get('duration') or 0)
            if not math.isfinite(actual) or abs(actual - duration) > 1:
                raise ValueError('公开版超出限制，转码未完整完成；原件保持私有。')
        if not 0 < item.stat().st_size <= LIMIT:
            raise ValueError('公开版超过 25 MiB，原件保持私有。')
        poster = video and not hdr
        if poster:
            thumb = item.with_name('poster.webp')
            transcode(item, thumb, ['-map', '0:v:0', '-frames:v', '1', '-vf',
                      'scale=720:720:force_original_aspect_ratio=decrease:force_divisible_by=2', '-c:v', 'libwebp'])
            thumb.replace(dest.with_suffix('.webp'))
        item.replace(dest.with_suffix(extension))
    return {'ext': extension, 'hdr': hdr, 'poster': poster}
