(function () {
  'use strict';
  var REPO = 'Levia808/blog';
  var ROOT = 'static/media/';
  var OAUTH = 'https://sveltia-cms-auth.18013013170.workers.dev';
  var MAX_BYTES = 25 * 1024 * 1024;
  var cachedIdentity = null;
  var cachedToken = null;
  var authPopup = null;
  var authResolve = null;
  var authReject = null;
  var authTimer = null;

  function token() {
    try { return window.localStorage.getItem('blog_gh_publish_token') || ''; } catch (_) { return ''; }
  }
  function error(message, status) {
    var e = new Error(message); e.status = status || 0; return e;
  }
  async function api(path, method, body, onProgress, expectedToken) {
    var credential = expectedToken || token();
    if (!credential || credential !== token()) throw error('请先授权 GitHub 仓库发布。', 401);
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open(method || 'GET', 'https://api.github.com' + path);
      xhr.timeout = 120000;
      xhr.setRequestHeader('Authorization', 'Bearer ' + credential);
      xhr.setRequestHeader('Accept', 'application/vnd.github+json');
      if (body) xhr.setRequestHeader('Content-Type', 'application/json');
      if (onProgress) xhr.upload.onprogress = onProgress;
      xhr.onerror = function () { reject(error('GitHub 暂时无法连接，文件仍保存在此设备。')); };
      xhr.ontimeout = function () { reject(error('GitHub 请求超时，稍后自动重试。', 408)); };
      xhr.onabort = function () { reject(error('上传已中断，稍后自动重试。', 408)); };
      xhr.onload = function () {
        var value;
        try { value = JSON.parse(xhr.responseText || '{}'); } catch (_) { value = {}; }
        if (xhr.status < 200 || xhr.status >= 300) reject(error(value.message || 'GitHub 操作失败', xhr.status));
        else resolve(value);
      };
      xhr.send(body ? JSON.stringify(body) : null);
    });
  }
  async function session() {
    var credential = token();
    if (!credential) return null;
    if (cachedToken === credential && cachedIdentity) return { user: cachedIdentity };
    var results = await Promise.all([api('/user'), api('/repos/' + REPO)]);
    if (credential !== token()) throw error('GitHub 账号已变化，请重试。', 401);
    if (!results[1].permissions || !results[1].permissions.push) throw error('该 GitHub 账号没有此仓库的发布权限。', 403);
    cachedToken = credential;
    cachedIdentity = { id: 'github:' + results[0].id, login: results[0].login };
    return { user: cachedIdentity };
  }
  async function owner(expectedUserId) {
    var current = await session();
    if (!current || expectedUserId && current.user.id !== expectedUserId) {
      var e = error('请使用创建此任务的 GitHub 账号重新授权。', 401); e.pwaDefer = true; throw e;
    }
    return current.user;
  }
  function pathFor(bucket, name) {
    if (!/^(media|avatars|threads-reposts|user-audio)$/.test(bucket) || !name ||
        /[\x00-\x1f\\?#]/.test(name) || name.split('/').some(function (part) { return !part || part === '.' || part === '..'; })) {
      throw error('无效的媒体路径。', 400);
    }
    return ROOT + bucket + '/' + name;
  }
  function postPath(path) {
    if (typeof path !== 'string' || !/^content\/posts\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.md$/.test(path)) {
      throw error('无效的文章路径。', 400);
    }
    return path;
  }
  function publicUrl(bucket, name) {
    var value = window.BLOG_PAGES_MEDIA_ORIGIN || 'https://blog-go3.pages.dev';
    var parsed = new URL(value);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) throw error('媒体发布地址必须是 HTTPS 域名。', 400);
    return parsed.origin + '/' + pathFor(bucket, name).slice(7).split('/').map(encodeURIComponent).join('/');
  }
  function validateFile(file) {
    if (!file || !file.size || file.size > MAX_BYTES) throw error('Pages 单个文件不能超过 25 MiB；请先压缩视频或缩小尺寸。', 413);
    if (!/^(image|video|audio|font)\//i.test(file.type || '') && !/\.(ttf|otf|woff2?|eot)$/i.test(file.name || '')) throw error('仅支持图片、视频、音频和字体。', 415);
    if (/\.(?:html?|m?js|css|json|xml|wasm)$/i.test(file.name || '')) throw error('该文件类型不能作为公开媒体发布。', 415);
    if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name || '')) throw error('请将 SVG 转为 PNG 或 WebP 后上传。', 415);
  }
  async function base64(file) {
    var bytes = new Uint8Array(await file.arrayBuffer());
    var chunks = [];
    for (var i = 0; i < bytes.length; i += 32768) chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 32768)));
    return btoa(chunks.join(''));
  }
  async function commit(entries, expectedUserId, onProgress, assertActive, checkCapacity) {
    await owner(expectedUserId);
    var credential = token();
    var uploadedBytes = 0;
    var totalBytes = entries.reduce(function (sum, item) { return sum + (item.file ? item.file.size : 0); }, 0);
    entries.forEach(function (item) {
      if (!item.file) return;
      if (/^content\/posts\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.md$/.test(item.path)) {
        if (item.file.type !== 'text/markdown' || item.file.size > 8 * 1024 * 1024) throw error('文章文件无效或超过 8 MiB。', 413);
      } else if (item.path === 'data/perception.json' || item.path === 'data/perception-films.json') {
        if (item.file.type !== 'application/json' || item.file.size > 950000) throw error('收藏资料过大，请精简内容后再保存。', 413);
      } else validateFile(item.file);
    });
    function capacity(tree) {
      if (tree.truncated) throw error('仓库文件清单不完整，发布已停止。', 422);
      var sizes = new Map(tree.tree.filter(function (node) {
        return node.type === 'blob' && /^(static|assets|content)\//.test(node.path);
      }).map(function (node) { return [node.path, node.size || 0]; }));
      entries.forEach(function (item) { if (item.file) sizes.set(item.path, item.file.size); });
      var total = Array.from(sizes.values()).reduce(function (sum, size) { return sum + size; }, 0);
      if (total >= 800 * 1024 * 1024 || sizes.size >= 18000) throw error('公开站点接近容量上限，未发布。', 413);
    }
    var preflight = null;
    if (checkCapacity || entries.some(function (item) { return Object.prototype.hasOwnProperty.call(item, 'expectedSha'); })) {
      preflight = await api('/repos/' + REPO + '/git/trees/main?recursive=1', 'GET', null, null, credential);
      if (preflight.truncated) throw error('仓库文件清单不完整，保存已停止。', 422);
      if (checkCapacity) capacity(preflight);
      checkExpected(preflight);
    }
    function checkExpected(tree) {
      entries.forEach(function (item) {
        if (!Object.prototype.hasOwnProperty.call(item, 'expectedSha')) return;
        var existing = tree.tree.find(function (node) { return node.type === 'blob' && node.path === item.path; });
        if ((existing && existing.sha || null) !== (item.expectedSha || null)) {
          throw error(item.path === 'data/perception-films.json' ? '影片资料已更新，请重新加载。' : item.path === 'data/perception.json' ? '唱片已在其他窗口更新，请重新加载。' : '这篇文章已在其他窗口更新。请重新载入后再保存，避免覆盖新内容。', 409);
        }
      });
    }
    var blobs = [];
    for (var item of entries) {
      var sha = null;
      if (item.file) {
        var blob = await api('/repos/' + REPO + '/git/blobs', 'POST', { content: await base64(item.file), encoding: 'base64' }, function (event) {
          if (onProgress && event.total) onProgress({ loaded: uploadedBytes + Math.min(item.file.size, item.file.size * event.loaded / event.total), total: totalBytes });
        }, credential);
        sha = blob.sha;
        uploadedBytes += item.file.size;
      }
      blobs.push({ path: item.path, mode: '100644', type: 'blob', sha: sha, upsert: item.upsert, expectedSha: item.expectedSha });
    }
    for (var attempt = 0; attempt < 3; attempt++) {
      await owner(expectedUserId);
      var head = await api('/repos/' + REPO + '/git/ref/heads/main', 'GET', null, null, credential);
      var parent = await api('/repos/' + REPO + '/git/commits/' + head.object.sha, 'GET', null, null, credential);
      var tree = await api('/repos/' + REPO + '/git/trees/' + parent.tree.sha + '?recursive=1', 'GET', null, null, credential);
      if (tree.truncated) throw error('仓库文件清单不完整，上传已停止。', 422);
      if (checkCapacity) capacity(tree);
      checkExpected(tree);
      var changed = blobs.filter(function (item) {
        var existing = tree.tree.find(function (node) { return node.path === item.path; });
        if (item.expectedSha && (!existing || existing.sha !== item.expectedSha)) throw error('仓库唱片资料已更新，请重新加载后再保存。', 409);
        if (existing && item.sha && existing.sha !== item.sha && !item.upsert) throw error('同名文件已存在，未覆盖原文件。', 409);
        return item.sha ? !existing || existing.sha !== item.sha : !!existing;
      });
      if (!changed.length) return { commit: head.object.sha, unchanged: true, blobs: blobs.map(function (item) { return { path: item.path, sha: item.sha }; }) };
      var nextTree = await api('/repos/' + REPO + '/git/trees', 'POST', {
        base_tree: parent.tree.sha,
        tree: changed.map(function (item) { return { path: item.path, mode: item.mode, type: item.type, sha: item.sha }; })
      }, null, credential);
      var next = await api('/repos/' + REPO + '/git/commits', 'POST', { message: entries.commitMessage || 'Publish blog media', tree: nextTree.sha, parents: [head.object.sha] }, null, credential);
      try {
        if (assertActive) await assertActive();
        await owner(expectedUserId);
        try {
          await api('/repos/' + REPO + '/git/refs/heads/main', 'PATCH', { sha: next.sha, force: false }, null, credential);
        } catch (e) {
          e.commitMayHaveSucceeded = !e.status || e.status === 408 || e.status >= 500;
          throw e;
        }
        return { commit: next.sha, blobs: blobs.map(function (item) { return { path: item.path, sha: item.sha }; }) };
      } catch (e) { if ((e.status !== 409 && e.status !== 422) || attempt === 2) throw e; }
    }
  }
  function from(bucket) {
    return {
      provider: 'github-pages',
      getPublicUrl: function (name) { return { data: { publicUrl: publicUrl(bucket, name) } }; },
      upload: function (name, file, options) { return this.uploadBatch([{ path: name, file: file, options: options || {} }]); },
      uploadBatch: async function (items, options) {
        try {
          if (window.BLOG_PRIVATE_MEDIA_ONLY && !(window.BLOG_MEDIA_BACKEND === 'github-pages' && bucket === 'user-audio')) throw error('新文件只存服务器。已排队的文件仍留在原设备，请从后台打开服务器媒体库。', 422);
          var entries = items.map(function (item) { return { path: pathFor(bucket, item.path), file: item.file, upsert: !!(item.options && item.options.upsert) }; });
          var result = await commit(entries, options && options.expectedUserId, options && options.onUploadProgress || items[0].options && items[0].options.onUploadProgress, options && options.assertActive, bucket === 'user-audio');
          return { data: result, error: null };
        } catch (e) { return { data: null, error: e }; }
      },
      remove: async function (names) {
        try { return { data: await commit(names.map(function (name) { return { path: pathFor(bucket, name), file: null }; })), error: null }; }
        catch (e) { return { data: null, error: e }; }
      }
    };
  }
  async function list() {
    await owner();
    var head = await api('/repos/' + REPO + '/git/trees/main?recursive=1');
    if (head.truncated) throw error('仓库文件清单不完整。', 422);
    return head.tree.filter(function (item) { return item.type === 'blob' && item.path.startsWith(ROOT) && !/(?:^|\/)preview-/.test(item.path); }).map(function (item) {
      var parts = item.path.slice(ROOT.length).split('/');
      var bucket = parts.shift();
      return { name: parts[parts.length - 1], gh_path: item.path, sha: item.sha, size: item.size, url: publicUrl(bucket, parts.join('/')), source: 'github' };
    });
  }
  async function listPosts() {
    await owner();
    var tree = await api('/repos/' + REPO + '/git/trees/main?recursive=1');
    if (tree.truncated) throw error('文章清单不完整，已停止加载。', 422);
    return tree.tree
      .filter(function (item) { return item.type === 'blob' && /^content\/posts\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.md$/.test(item.path); })
      .map(function (item) { return { path: item.path, sha: item.sha, size: item.size || 0 }; })
      .sort(function (a, b) { return b.path.localeCompare(a.path); });
  }
  async function readPost(path) {
    postPath(path);
    await owner();
    var tree = await api('/repos/' + REPO + '/git/trees/main?recursive=1');
    if (tree.truncated) throw error('文章清单不完整，已停止读取。', 422);
    var item = tree.tree.find(function (node) { return node.type === 'blob' && node.path === path; });
    if (!item) throw error('文章已不存在，请返回列表刷新。', 404);
    var blob = await api('/repos/' + REPO + '/git/blobs/' + item.sha);
    var binary = atob(String(blob.content || '').replace(/\s/g, ''));
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return { path: path, sha: item.sha, content: new TextDecoder().decode(bytes) };
  }
  async function savePost(path, content, expectedSha, media, expectedUserId, assertActive) {
    postPath(path);
    if (typeof content !== 'string') throw error('文章内容无效。', 400);
    var articleFile = new File([content], path.split('/').pop(), { type: 'text/markdown' });
    var entries = [{ path: path, file: articleFile, upsert: true, expectedSha: expectedSha || null }];
    (media || []).forEach(function (item) {
      if (!item || !/^static\/media\/posts\/[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(item.path) || !(item.file instanceof Blob)) {
        throw error('文章附件无效。', 400);
      }
      entries.push({ path: item.path, file: item.file, upsert: false });
    });
    entries.commitMessage = 'Write blog post: ' + path.split('/').pop().replace(/\.md$/, '');
    var result;
    try {
      result = await commit(entries, expectedUserId, null, assertActive, true);
    } catch (e) {
      if (!e.commitMayHaveSucceeded) throw e;
      try {
        var current = await readPost(path);
        if (current.content === content) return { commit: null, path: path, sha: current.sha, reconciled: true };
      } catch (_) {}
      throw e;
    }
    var articleBlob = result.blobs.find(function (item) { return item.path === path; });
    return { commit: result.commit, path: path, sha: articleBlob && articleBlob.sha };
  }
  async function upload(file, options) {
    options = options || {};
    var user = await owner(options.expectedUserId);
    var pair = /^image\//.test(file.type) && window.PwaSync ? await window.PwaSync.prepareImage(file) : null;
    if (!pair && /^image\//.test(file.type) && window.Admin) pair = await window.Admin.compressImage(file);
    var original = pair && pair.original || file;
    var name = original.name.replace(/[^\w.\-]+/g, '-').replace(/^-+|-+$/g, '') || 'media';
    if (!/^[a-zA-Z0-9_-]+$/.test(options.operationId || '')) throw error('缺少稳定的上传任务编号。', 400);
    var path = user.id.replace(':', '-') + '/' + options.operationId + '-' + name;
    var items = [{ path: path, file: original, options: { upsert: false } }];
    if (pair && pair.preview) items.push({ path: path.slice(0, path.lastIndexOf('/') + 1) + 'preview-' + path.slice(path.lastIndexOf('/') + 1), file: pair.preview, options: { upsert: false } });
    var result = await from('media').uploadBatch(items, options);
    if (result.error) throw result.error;
    return { public_url: publicUrl('media', path), commit: result.data.commit, file_name: original.name };
  }
  async function contentName(copy, ext) {
    var hash = new Uint8Array(await window.crypto.subtle.digest('SHA-256', await copy.arrayBuffer()));
    return Array.from(hash, function (byte) { return byte.toString(16).padStart(2, '0'); }).join('') + '.' + ext;
  }

  // Publish the catalog and new covers together. A stale editor must not leave orphan images.
  async function saveFilms(json, batch, expectedSha) {
    if (!/^[a-f0-9]{40}$/i.test(expectedSha || '')) throw error('请重新加载影片资料。', 400);
    var source = JSON.parse(json);
    var problem = window.PerceptionFilmsData.validateCatalog(source, window.BLOG_PAGES_MEDIA_ORIGIN);
    if (problem) throw error(problem, 400);
    var user = await owner();
    var entries = [{path:'data/perception-films.json', file:new File([json],'perception-films.json',{type:'application/json'}), expectedSha:expectedSha, upsert:true}];
    for (var item of batch) {
      if (!/^perception-films\/[a-z0-9-]+\/[a-zA-Z0-9_-]+\.webp$/.test(item.path) || item.file.type !== 'image/webp') throw error('影视媒体路径或格式无效。',400);
      entries.push({path:pathFor('media',item.path),file:item.file,upsert:false});
    }
    entries.commitMessage = '更新感知页影视收藏和已审核海报';
    var result = await commit(entries, user.id, null, null, true);
    return {content:{sha:result.blobs[0].sha},commit:{sha:result.commit}};
  }

  async function savePerception(catalog, expectedSha) {
    if (!/^[a-f0-9]{40}$/i.test(expectedSha || '') || !Array.isArray(catalog.albums)) throw error('请重新加载唱片资料。', 400);
    var user = await owner();
    var files = new Map();
    var albums = [];
    for (var record of catalog.albums) {
      var album = Object.assign({}, record);
      if (album.cover && album.cover.startsWith('data:')) {
        var match = /^data:image\/(jpeg|png|webp);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(album.cover);
        if (!match || match[2].length > 3500000) throw error('封面格式或大小不符合要求。', 400);
        var bytes = Uint8Array.from(atob(match[2]), function (c) { return c.charCodeAt(0); });
        var file = new Blob([bytes], {type:'image/' + match[1]});
        var name = await contentName(file, match[1]);
        var path = pathFor('media', 'perception/' + name);
        files.set(path, {path: path, file: file});
        album.cover = path.slice(6);
        delete album.asset;
      }
      albums.push(album);
    }
    var json = JSON.stringify(Object.assign({}, catalog, {albums: albums}), null, 2) + '\n';
    var data = new File([json], 'perception.json', {type:'application/json'});
    var entries = [{path:'data/perception.json', file:data, expectedSha:expectedSha, upsert:true}].concat(Array.from(files.values()));
    entries.commitMessage = '更新感知页唱片与封面';
    var result = await commit(entries, user.id, null, null, true);
    return {commit:result.commit, sha:result.blobs[0].sha, albums:albums};
  }

  async function publishServerCopy(blob, onProgress, poster, assertActive) {
    async function entry(copy, ext) {
      if (!(copy instanceof Blob) || !ext || !copy.size || copy.size > MAX_BYTES) throw error('公开副本无效或超过 25 MiB。', 413);
      var name = await contentName(copy, ext);
      return { path: pathFor('media', 'ecs/' + name), file: new File([copy], name, { type: copy.type }) };
    }
    var ext = { 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4', 'audio/mpeg': 'mp3' }[blob && blob.type];
    var copies = [await entry(blob, ext)];
    if (poster) copies.push(await entry(poster, ext === 'mp4' && poster.type === 'image/webp' && 'webp'));
    var user = await owner();
    await commit(copies, user.id, onProgress, assertActive, true);
    return { url: copies[0].path.slice(6), poster: copies[1] && copies[1].path.slice(6) };
  }
  function serverCopyPath(path) {
    return /^\/media\/media\/ecs\/[0-9a-f]{64}\.(?:png|webp|mp4|mp3)$/.test(path);
  }
  async function published(url) {
    var origin = new URL(window.BLOG_PAGES_MEDIA_ORIGIN || 'https://blog-go3.pages.dev').origin;
    var parsed = new URL(url);
    if (parsed.origin !== origin || !parsed.pathname.startsWith('/media/')) return;
    var assets = [parsed];
    var poster = serverCopyPath(parsed.pathname) && parsed.pathname.endsWith('.mp4') && /^#poster=([0-9a-f]{64}\.webp)$/.exec(parsed.hash);
    if (poster) assets.push(new URL(poster[1], parsed));
    parsed.hash = '';
    await Promise.all(assets.map(async function (asset) {
      var response;
      try { response = await fetch(asset.href, { method: 'HEAD', cache: 'no-store', redirect: 'error' }); } catch (_) {}
      var mime = response && response.headers.get('Content-Type') || '';
      var expected = { png:'image/png', webp:'image/webp', mp4:'video/mp4', mp3:'audio/mpeg' }[asset.pathname.split('.').pop()];
      var served = serverCopyPath(asset.pathname) ? mime.split(';')[0].trim().toLowerCase() === expected : !/text\/html/i.test(mime);
      if (!response || response.status !== 200 || !served) throw error('媒体已提交，正在等待 Pages 部署；稍后自动检查。', 425);
    }));
  }
  function finishAuth(e, credential) {
    clearInterval(authTimer);
    var resolve = authResolve, reject = authReject;
    authResolve = authReject = null;
    if (authPopup && !authPopup.closed) authPopup.close();
    authPopup = null;
    if (e) { if (reject) reject(e); return; }
    try { window.localStorage.setItem('blog_gh_publish_token', credential); }
    catch (_) { if (reject) reject(error('浏览器无法保存授权，请允许此站点存储后重试。')); return; }
    cachedIdentity = cachedToken = null;
    session().then(function (value) { window.dispatchEvent(new CustomEvent('github-publish:auth')); if (resolve) resolve(value); }).catch(function (e) { if (reject) reject(e); });
  }
  function authorize() {
    if (authResolve) return Promise.reject(error('授权窗口已打开，请先完成授权。'));
    authPopup = window.open(OAUTH + '/auth?provider=github&scope=repo&site_id=' + encodeURIComponent(location.hostname) + '&state=' + encodeURIComponent(window.crypto.randomUUID()), 'sveltia_oauth', 'width=560,height=720');
    if (!authPopup) return Promise.reject(error('请允许授权弹窗后重试。'));
    return new Promise(function (resolve, reject) {
      authResolve = resolve; authReject = reject;
      authTimer = setInterval(function () { if (!authPopup || authPopup.closed) finishAuth(error('GitHub 授权已取消。')); }, 1000);
    });
  }
  window.addEventListener('message', function (event) {
    if (!authPopup || event.source !== authPopup || event.origin !== OAUTH || typeof event.data !== 'string') return;
    if (event.data === 'authorizing:github') authPopup.postMessage('authorizing:github', OAUTH);
    else if (event.data.startsWith('authorization:github:')) {
      try {
        var result = JSON.parse(event.data.slice(event.data.indexOf('{')));
        if (!event.data.startsWith('authorization:github:success:') || !result.token) finishAuth(error(result.error || 'GitHub 授权失败。'));
        else finishAuth(null, result.token);
      } catch (_) { finishAuth(error('GitHub 授权回包无效。')); }
    }
  });
  window.GitHubMedia = { from: from, list: list, listPosts: listPosts, readPost: readPost, savePost: savePost, upload: upload, session: session, authorize: authorize, validateFile: validateFile, published: published, publishServerCopy: publishServerCopy, savePerception: savePerception, saveFilms: saveFilms };
})();
