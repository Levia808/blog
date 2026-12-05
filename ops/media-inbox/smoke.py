"""Run the inbox against temporary state and real image, audio and video samples."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
from urllib.parse import quote, urlencode
from PIL import Image

BASE = Path(__file__).resolve().parent


class UnixHTTP(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.settimeout(10)
        self.sock.connect(str(uds))


def call(method, path, data=None, owner=True, origin='https://fixture.test', headers=None):
    req = UnixHTTP('localhost')
    extra = {'Origin': origin, **(headers or {})}
    if owner:
        extra['Tailscale-User-Login'] = 'owner@example.test'
    req.request(method, path, body=data, headers=extra)
    res = req.getresponse()
    response = res.status, dict(res.getheaders()), res.read()
    req.close()
    return response


def fixture(*args):
    subprocess.run(['/usr/bin/ffmpeg', '-nostdin', '-v', 'error', '-filter_threads', '1', *args], check=True)


with tempfile.TemporaryDirectory(prefix='levia-inbox-test-') as tmp:
    root = Path(tmp)
    state = root / 'state'
    state.mkdir()
    uds = root / 'http.sock'
    img = root / 'image.png'
    Image.new('RGB', (2400, 1600), 'darkred').save(img)
    sdr = root / 'sdr.mp4'
    fixture('-f','lavfi','-i','testsrc2=size=1440x810:rate=12:duration=1','-c:v','libx264','-threads','2','-pix_fmt','yuv420p',str(sdr))
    hdr = root / 'hdr.mp4'
    fixture('-f','lavfi','-i','testsrc2=size=128x96:rate=12:duration=1','-c:v','libx265','-threads','2','-x265-params','pools=none:frame-threads=1:log-level=error','-pix_fmt','yuv420p10le','-color_primaries','bt2020','-color_trc','arib-std-b67','-colorspace','bt2020nc',str(hdr))
    audio = root / 'audio.flac'
    fixture('-f','lavfi','-i','sine=frequency=550:duration=1','-c:a','flac',str(audio))
    proc = subprocess.Popen([sys.executable, '-I', str(BASE/'media-inbox.py')], env={**os.environ,
        'RUNTIME_DIRECTORY':str(root),'STATE_DIRECTORY':str(state),'LEVIA_MEDIA_OWNER':'owner@example.test',
        'LEVIA_MEDIA_ORIGIN':'https://fixture.test'}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(80):
            if uds.exists(): break
            time.sleep(.05)
        assert uds.exists(), proc.poll()
        assert call('GET', '/', owner=False)[0] == 403
        assert call('POST', '/upload?name=bad.png', b'x', origin='https://outside.test')[0] == 403
        assert call('GET', '/', owner=True)[0] == 200
        for path, mime, expect_hdr in [(img,'image/webp',False),(sdr,'video/mp4',False),(hdr,'video/mp4',True),(audio,'audio/mpeg',False)]:
            original = path.read_bytes()
            status, _, raw = call('POST','/upload?'+urlencode({'name':path.name}),original)
            assert status == 201, (path, status, raw)
            entry = json.loads(raw)['entry']
            key = hashlib.sha256(original).hexdigest()
            assert entry == key + '--' + path.name and list(state.glob(key+'--*')) == [state/entry]
            status, _, again = call('POST','/upload?'+urlencode({'name':'other-'+path.name}),original)
            assert status == 200 and json.loads(again)['entry'] == entry
            for _ in range(150):
                info = json.loads(call('GET', '/status?'+urlencode({'entry':entry}))[2])
                if info['status'] != 'pending': break
                time.sleep(.1)
            assert info['status'] == 'ready' and info['hdr'] == expect_hdr, (path, info)
            copy = '/copy/'+key
            assert call('GET',copy,owner=False)[0] == 403
            code, headers, body = call('GET', copy)
            assert code == 200 and headers['Content-Type'] == mime and len(body) == info['size']
            code, headers, data = call('GET', copy, headers={'Range':'bytes=10-29'})
            assert code == 206 and data == body[10:30]
            assert call('GET', '/file/'+quote(entry))[2] == original
            photo_status, photo_headers, _ = call('GET', '/poster/'+key)
            assert photo_status == (200 if path == sdr else 404)
            if path == sdr: assert photo_headers['Content-Type'] == 'image/webp'
            if path == img:
                import io
                with Image.open(io.BytesIO(body)) as im:
                    assert im.size == (1920,1280) and not im.getexif()
            if path in (hdr, sdr):
                from prepare import inspect
                rendered = root / 'rendered.mp4'
                rendered.write_bytes(body)
                stream = next(s for s in inspect(rendered)['streams'] if s['codec_type']=='video')
                assert (stream.get('color_transfer') == 'arib-std-b67' and stream['pix_fmt'] == 'yuv420p10le') if path == hdr else stream['width'] == 1280
        fake = b'not a decodable picture'
        _, _, receipt = call('POST','/upload?name=fake.png',fake)
        entry = json.loads(receipt)['entry']
        for _ in range(60):
            info = json.loads(call('GET','/status?'+urlencode({'entry':entry}))[2]);
            if info['status'] != 'pending': break
            time.sleep(.1)
        assert info['status'] == 'failed' and call('GET','/copy/'+entry[:64])[0] == 404
        assert call('GET','/file/'+quote(entry))[2] == fake
        print('Owner and origin required; content dedupe, original integrity, WebP, SDR MP4, 10-bit HLG, FLAC to MP3, byte ranges, and private failure passed.')
    finally:
        proc.terminate(); proc.wait(timeout=5)
