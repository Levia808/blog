"""Check the photo API against a real private inbox, with an isolated store."""
import http.client
import io
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time

from PIL import Image


class UnixHTTP(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(10)
        self.sock.connect(self.host)


def check(inbox):
    photo = io.BytesIO()
    Image.new('RGB', (2200, 1500), (20, 140, 20)).save(photo, 'PNG')
    original = photo.getvalue()
    own = {'Tailscale-User-Login': 'owner@example.test'}
    origin = 'https://l3via.cc.cd'
    trusted = {**own, 'Origin': origin, 'X-Levia-Photo': '1'}
    preflight = {**own, 'Origin': origin, 'Access-Control-Request-Method': 'POST',
                 'Access-Control-Request-Headers': 'content-type,x-levia-photo', 'Access-Control-Request-Private-Network': 'true'}
    upload = '/photo-upload?name=synthetic.png'
    with tempfile.TemporaryDirectory(prefix='levia-photo-test-') as tmp:
        env = os.environ | {'STATE_DIRECTORY': tmp, 'RUNTIME_DIRECTORY': tmp,
                            'LEVIA_MEDIA_OWNER': own['Tailscale-User-Login'], 'LEVIA_MEDIA_ORIGIN': 'https://tailnet.example.test'}
        with subprocess.Popen([sys.executable, str(inbox)], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as proc:
            try:
                endpoint = Path(tmp) / 'http.sock'
                for _ in range(80):
                    if endpoint.is_socket():
                        break
                    if proc.poll() is not None:
                        raise RuntimeError('Inbox exited')
                    time.sleep(0.05)

                def request(method, path, headers, body=None):
                    con = UnixHTTP(str(endpoint))
                    try:
                        con.request(method, path, body=body, headers=headers)
                        res = con.getresponse()
                        return res.status, res.headers, res.read()
                    finally:
                        con.close()

                status, headers, _ = request('OPTIONS', upload, preflight)
                assert status == 204 and headers['Access-Control-Allow-Origin'] == origin
                assert headers['Access-Control-Allow-Private-Network'] == 'true'
                assert request('OPTIONS', upload, {k:v for k,v in preflight.items() if k not in own})[0] == 403
                status, headers, _ = request('OPTIONS', upload, preflight | {'Origin':'https://l3via.cc.cd.example.test'})
                assert status == 403 and not headers.get('Access-Control-Allow-Origin')
                assert request('POST', upload, trusted | {'X-Levia-Photo':'0'}, original)[0] == 403
                assert request('POST', '/upload?name=blocked.png', trusted, original)[0] == 403
                assert request('POST', '/photo-upload?name=blocked.mp4', trusted, original)[0] == 415
                status, headers, body = request('POST', upload, trusted, original)
                assert status == 201 and headers['Access-Control-Allow-Origin'] == origin, body
                receipt = json.loads(body)['receipt']
                status, _, body = request('POST', upload, trusted | {'Origin':'https://blog-go3.pages.dev'}, original)
                assert status == 200 and json.loads(body)['receipt'] == receipt
                key = receipt.split('.')[0]
                assert (Path(tmp) / (key + '--synthetic.png')).read_bytes() == original
                assert len(list(Path(tmp).glob(key + '--*'))) == 1
                status_path = '/photo-status/' + receipt
                for _ in range(80):
                    status, _, body = request('GET', status_path, trusted)
                    assert status == 200
                    result = json.loads(body)
                    if result['status'] != 'pending':
                        break
                    time.sleep(0.1)
                assert result['status'] == 'ready', result
                assert request('GET', status_path[:-64] + '0'*64, trusted)[0] == 404
                assert request('GET', '/photo-copy/' + receipt, {'Origin':origin, 'X-Levia-Photo':'1'})[0] == 403
                status, headers, body = request('GET', '/photo-copy/' + receipt, trusted)
                assert status == 200 and headers['Content-Type'] == 'image/webp'
                with Image.open(io.BytesIO(body)) as copy:
                    assert copy.width == 1920 and copy.format == 'WEBP'
                for old_path in ['/', '/file/' + key + '--synthetic.png', '/copy/' + key]:
                    status, headers, _ = request('GET', old_path, trusted)
                    assert status == 200 and not headers.get('Access-Control-Allow-Origin')
                assert request('OPTIONS', '/status?entry=synthetic.png', preflight)[0] == 403
                print('Private photo API: upload, deduplication, original integrity, real WebP, both origins, receipt and owner isolation passed.')
            finally:
                proc.terminate()
                proc.wait(timeout=10)


if __name__ == '__main__':
    check(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'ops/media-inbox/media-inbox.py')
