#!/usr/bin/env python3
"""Private upload inbox for the blog; reachable only via Tailscale Serve."""
import hashlib
import hmac
import html
import json
import shutil
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import re
import socketserver
import tempfile
from http.server import BaseHTTPRequestHandler
from subprocess import SubprocessError
from urllib.parse import parse_qs, quote, unquote, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
from prepare import PICTURES, prepare

STORE = Path(os.environ['STATE_DIRECTORY'])
SOCKET = Path(os.environ['RUNTIME_DIRECTORY']) / 'http.sock'
PHOTO_ORIGINS = {'https://l3via.cc.cd', 'https://blog-go3.pages.dev'}
PHOTO_UPLOAD = '/photo-upload'
PHOTO_RESULT = re.compile(r'/photo-(status|copy)/([a-f0-9]{64})\.([a-f0-9]{64})')
PHOTO_SECRET = os.urandom(32)
OWNER = os.environ['LEVIA_MEDIA_OWNER']
ORIGIN = os.environ['LEVIA_MEDIA_ORIGIN']
MAX_SIZE = 250 * 1024 * 1024
TYPES = re.compile(r'\.(?:jpe?g|png|webp|gif|avif|heic|heif|bmp|mp4|webm|mov|mp3|flac|wav|ogg|opus|m4a|aac)$', re.I)
ENTRY = re.compile(r'[a-f0-9]{64}--[^/\\\x00-\x1f\x7f]{1,160}')


PREPARED = STORE / '.prepared'
MIME = {'.webp': 'image/webp', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg'}
LOCK = threading.Lock()
UPLOAD_SLOTS = threading.BoundedSemaphore(2)
WORKERS = ThreadPoolExecutor(max_workers=1)
PENDING = set()


def result(key):
    info = PREPARED / (key + '.json')
    if key in PENDING:
        return {'status': 'pending'}
    if not info.is_file():
        return {'status': 'idle'}
    data = json.loads(info.read_text())
    if data['status'] == 'ready':
        path = PREPARED / (key + data['ext'])
        if not path.is_file():
            return {'status': 'idle'}
        data.update(size=path.stat().st_size, mime=MIME[data['ext']])
    return data


def work(key, item):
    try:
        dest = PREPARED / key
        try:
            data = {'status': 'ready', **prepare(item, dest)}
        except ValueError as error:
            data = {'status': 'failed', 'reason': str(error)}
        except (OSError, SubprocessError, KeyError, RuntimeError):
            data = {'status': 'failed', 'reason': '无法生成公开副本。原件仍保存在服务器，可稍后重试或换用兼容格式。'}
        temporary = dest.with_suffix('.tmp')
        temporary.write_text(json.dumps(data))
        temporary.replace(dest.with_suffix('.json'))
    finally:
        with LOCK:
            PENDING.discard(key)


def queue(item):
    key = item.name.split('--', 1)[0]
    with LOCK:
        if key in PENDING or result(key)['status'] == 'ready':
            return True
        if len(PENDING) >= 6:
            return False
        PENDING.add(key)
        WORKERS.submit(work, key, item)
    return True


def photo_signature(key):
    return hmac.new(PHOTO_SECRET, key.encode('ascii'), hashlib.sha256).hexdigest()


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(45)

    def address_string(self):
        return 'tailscale-serve'

    def photo_origin(self):
        origins = self.headers.get_all('Origin') or []
        return origins[0] if len(origins) == 1 and origins[0] in PHOTO_ORIGINS else None

    def photo_request(self):
        if not self.owner():
            return False
        if self.photo_origin() and self.headers.get_all('X-Levia-Photo') == ['1']:
            return True
        self.reply(403, '只允许博客页面操作此上传入口。', head=self.command == 'HEAD')
        return False

    def do_OPTIONS(self):
        path = urlsplit(self.path).path
        method = 'POST' if path == PHOTO_UPLOAD else 'GET' if PHOTO_RESULT.fullmatch(path) else None
        if not method or not self.photo_origin() or self.headers.get('Access-Control-Request-Method') != method:
            return self.reply(403, '不允许此请求。')
        if not self.owner():
            return
        self.headers_for(204, 'text/plain', 0)
        self.send_header('Access-Control-Allow-Methods', method)
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, X-Levia-Photo')
        if self.headers.get('Access-Control-Request-Private-Network') == 'true':
            self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.end_headers()

    def headers_for(self, status, mime, length):
        self.send_response(status)
        path = urlsplit(self.path).path
        if path == PHOTO_UPLOAD or PHOTO_RESULT.fullmatch(path):
            self.send_header('Vary', 'Origin')
            if origin := self.photo_origin():
                self.send_header('Access-Control-Allow-Origin', origin)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(length))
        self.send_header('Cache-Control', 'private, no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('X-Robots-Tag', 'noindex, nofollow')
        self.send_header('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; media-src 'self'; frame-ancestors 'none'; base-uri 'none'")

    def reply(self, status, body, mime='text/plain; charset=utf-8', head=False):
        data = body.encode()
        self.headers_for(status, mime, len(data))
        self.end_headers()
        if not head:
            self.wfile.write(data)

    def owner(self):
        if self.headers.get_all('Tailscale-User-Login') == [OWNER]:
            return True
        self.reply(403, '需要媒体库所有者身份。', head=self.command == 'HEAD')
        return False

    def library(self):
        files = sorted((p for p in STORE.iterdir() if ENTRY.fullmatch(p.name)), key=lambda p: p.stat().st_mtime, reverse=True)
        items = ''.join(
            f'<li><div><a href="/file/{quote(p.name)}">{html.escape(p.name.split("--",1)[1])}</a>'
            f'<small>{p.stat().st_size / 1024 / 1024:.2f} MiB · 私有原件</small></div>'
            f'<button type="button" data-entry="{html.escape(p.name, quote=True)}">查看公开版</button></li>' for p in files[:300])
        return PAGE.replace('<!--rows-->', items or '<li>暂无上传</li>')

    def do_HEAD(self):
        self.do_GET(head=True)

    def do_GET(self, head=False):
        path = urlsplit(self.path).path
        if match := PHOTO_RESULT.fullmatch(path):
            if not self.photo_request():
                return
            action, key, signature = match.groups()
            if not hmac.compare_digest(signature, photo_signature(key)):
                return self.reply(404, '上传凭据已失效，请重新上传。', head=head)
            data = result(key)
            if action == 'status':
                return self.reply(200, json.dumps(data), 'application/json', head)
            if data['status'] == 'ready' and data['mime'] == 'image/webp':
                return self.serve_copy(PREPARED / (key + '.webp'), 'image/webp', head)
            return self.reply(404, '没有可用的公开图片。', head=head)
        if not self.owner():
            return
        if path == '/':
            return self.reply(200, self.library(), 'text/html; charset=utf-8', head)
        if path == '/upload.js':
            return self.reply(200, (CODE / 'upload.js').read_text(), 'text/javascript; charset=utf-8', head)
        if path == '/inbox.css':
            return self.reply(200, (CODE / 'inbox.css').read_text(), 'text/css; charset=utf-8', head)
        key = path.removeprefix('/copy/')
        if path.startswith('/copy/') and re.fullmatch(r'[a-f0-9]{64}', key):
            data = result(key)
            if data['status'] == 'ready':
                return self.serve_copy(PREPARED / (key + data['ext']), data['mime'], head)
        key = path.removeprefix('/poster/')
        if path.startswith('/poster/') and re.fullmatch(r'[a-f0-9]{64}', key):
            data = result(key)
            thumb = PREPARED / (key + '.webp')
            if data['status'] == 'ready' and data.get('poster') and thumb.is_file():
                return self.serve_copy(thumb, MIME['.webp'], head)
        if path == '/status':
            item = self.entry(urlsplit(self.path))
            if item:
                return self.reply(200, json.dumps(result(item.name[:64])), 'application/json', head)
        if path.startswith('/file/'):
            name = unquote(path.removeprefix('/file/'))
            if ENTRY.fullmatch(name) and (item := STORE / name).is_file():
                with item.open('rb') as source:
                    self.headers_for(200, 'application/octet-stream', os.fstat(source.fileno()).st_size)
                    self.send_header('Content-Disposition', "attachment; filename*=UTF-8''" + quote(name.split('--', 1)[1]))
                    self.end_headers()
                    if not head:
                        while block := source.read(1024 * 1024):
                            self.wfile.write(block)
                return
        self.reply(404, '文件不存在。', head=head)

    def serve_copy(self, item, mime, head):
        with item.open('rb') as src:
            size = os.fstat(src.fileno()).st_size
            start, end, status = 0, size - 1, 200
            value = self.headers.get('Range') if not head else None
            if value:
                parts = re.fullmatch(r'bytes=(\d{0,12})-(\d{0,12})', value)
                if parts and parts[1]:
                    start = int(parts[1]); end = min(end, int(parts[2])) if parts[2] else end
                elif parts and parts[2]:
                    start = max(0, size - int(parts[2]))
                else:
                    start = size
                if not 0 <= start <= end:
                    self.headers_for(416, mime, 0)
                    self.send_header('Content-Range', f'bytes */{size}')
                    self.end_headers()
                    return
                status = 206
            self.headers_for(status, mime, end - start + 1)
            self.send_header('Accept-Ranges', 'bytes')
            if status == 206:
                self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
            self.end_headers()
            if not head:
                src.seek(start)
                remaining = end - start + 1
                while remaining:
                    block = src.read(min(remaining, 128 * 1024))
                    if not block:
                        break
                    self.wfile.write(block)
                    remaining -= len(block)

    def entry(self, url):
        name = parse_qs(url.query).get('entry', [''])[0]
        if ENTRY.fullmatch(name):
            item = STORE / name
            if item.is_file():
                return item
        return None

    def do_POST(self):
        url = urlsplit(self.path)
        photo = url.path == PHOTO_UPLOAD
        if photo:
            if not self.photo_request():
                return
        else:
            if not self.owner():
                return
            if self.headers.get_all('Origin') != [ORIGIN] or self.headers.get('Sec-Fetch-Site', 'same-origin') != 'same-origin':
                return self.reply(403, '请在媒体库页面上传。')
        if url.path == '/prepare':
            if not (item := self.entry(url)):
                return self.reply(404, '找不到原件。')
            return self.reply(202, '已加入处理队列。') if queue(item) else self.reply(429, '处理队列已满，请稍后重试。')
        if not photo and url.path != '/upload':
            return self.reply(404, '入口不存在。')
        names = parse_qs(url.query).get('name', [])
        name = names[0] if len(names) == 1 else ''
        if not re.fullmatch(r'[^/\\\x00-\x1f\x7f]{1,160}', name) or len(name.encode()) > 180 or not TYPES.search(name):
            return self.reply(415, '不支持此文件名或格式。')
        if photo and Path(name).suffix.lower() not in PICTURES | {'.heic', '.heif', '.avif'}:
            return self.reply(415, '这里只接受图片，请从服务器媒体库添加视频。')
        sizes = self.headers.get_all('Content-Length') or []
        if self.headers.get('Transfer-Encoding') or len(sizes) != 1 or not re.fullmatch(r'[0-9]{1,12}', sizes[0]):
            return self.reply(411, '需要文件长度。')
        size = int(sizes[0])
        if not 0 < size <= MAX_SIZE:
            return self.reply(413, '文件为空或超过 250 MiB。')
        if shutil.disk_usage(STORE).free < size + 4 * 1024 ** 3:
            return self.reply(507, '服务器可用空间不足，未写入文件。')
        if not UPLOAD_SLOTS.acquire(blocking=False):
            return self.reply(429, '已有文件正在上传，请稍后重试。')
        digest = hashlib.sha256()
        remaining = size
        try:
            with tempfile.NamedTemporaryFile(dir=STORE, prefix='.upload-') as output:
                while remaining:
                    block = self.rfile.read(min(remaining, 1024 * 1024))
                    if not block:
                        return self.reply(400, '上传未完成，请重试。')
                    digest.update(block)
                    output.write(block)
                    remaining -= len(block)
                output.flush()
                os.fsync(output.fileno())
                key = digest.hexdigest()
                with LOCK:
                    existing = next((p for p in STORE.glob(key + '--*') if ENTRY.fullmatch(p.name) and p.is_file()), None)
                    item = existing or STORE / (key + '--' + name)
                    if not existing:
                        os.link(output.name, item)
                fd = os.open(STORE, os.O_RDONLY | os.O_DIRECTORY)
                try:
                    os.fsync(fd)
                finally:
                    os.close(fd)
        except OSError:
            return self.reply(503, '上传中断或暂时无法写入，请重试。')
        finally:
            UPLOAD_SLOTS.release()
        queued = queue(item)
        result_data = {'queued': queued}
        if photo:
            result_data['receipt'] = key + '.' + photo_signature(key)
        else:
            result_data.update(entry=item.name, duplicate=bool(existing))
        self.reply(200 if existing else 201, json.dumps(result_data), 'application/json')


CODE = Path(__file__).resolve().parent
PAGE = (CODE / 'inbox.html').read_text()

if __name__ == '__main__':
    PREPARED.mkdir(mode=0o700, exist_ok=True)
    SOCKET.unlink(missing_ok=True)
    with socketserver.ThreadingUnixStreamServer(str(SOCKET), Handler) as server:
        os.chmod(SOCKET, 0o600)
        server.serve_forever()
