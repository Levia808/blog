/* Durable browser outbox. Authentication tokens are never copied into IndexedDB. */
(function () {
  'use strict';

  // Ordinary mobile tabs and installed apps share the same durable queue.
  var recoveryStyles = document.createElement('link');
  recoveryStyles.rel = 'stylesheet';
  recoveryStyles.href = new URL('../css/pwa-sync.css', document.currentScript && document.currentScript.src || location.href).href;
  document.head.appendChild(recoveryStyles);

  var DB_NAME = 'levia-blog-pwa-outbox';
  var DB_VERSION = 2;
  var STORE = 'tasks';
  var LEASE_MS = 60000;
  var LEASE_RENEW_MS = Math.floor(LEASE_MS / 3);
  var dbPromise = null;
  var activeUserId = null;
  var repositoryUserId = null;
  var draining = false;
  var retryTimer = null;
  var workerURL = null;
  var shownFailures = Object.create(null);
  var activeClaims = Object.create(null);
  var pageLeaving = false;
  var channel = null;
  try { if (window.BroadcastChannel) channel = new window.BroadcastChannel('levia-blog-outbox'); } catch (_) {}

  function isActiveUser(id) { return !!id && (id === activeUserId || id === repositoryUserId); }

  function uuid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }

  function emit(name, detail, remote) {
    name = name.replace(/^pwa-sync:/, '');
    var eventName = 'pwa-sync:' + name;
    var event;
    try { event = new CustomEvent(eventName, { detail: detail }); }
    catch (_) { event = document.createEvent('CustomEvent'); event.initCustomEvent(eventName, false, false, detail); }
    window.dispatchEvent(event);
    if (channel && !remote && /^(queued|processing|synced|failure|retrying|discarded|progress)$/.test(name)) {
      try {
        channel.postMessage(name === 'progress'
          ? { name: name, detail: { task: { id: detail.task.id, userId: detail.task.userId }, progress: detail.progress, stage: detail.stage } }
          : { name: 'changed' });
      } catch (_) {}
    }
  }

  if (channel) channel.onmessage = function (event) {
    var message = event.data || {};
    if (message.name === 'progress' && message.detail && message.detail.task && isActiveUser(message.detail.task.userId)) emit('progress', message.detail, true);
    else if (message.name === 'changed') { emit('changed', {}, true); schedule(200); }
  };

  function progress(task, stage, event) {
    task.syncStage = stage;
    var value = event && event.total > 0 ? Math.min(1, event.loaded / event.total) : null;
    emit('progress', { task: task, stage: stage, progress: value });
  }

  function openDb() {
    if (!window.indexedDB) return Promise.reject(new Error('此设备不支持本地任务保存；内容未提交，请保持页面并重试。'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        var store = db.objectStoreNames.contains(STORE)
          ? req.transaction.objectStore(STORE)
          : db.createObjectStore(STORE, { keyPath: 'id' });
        // Keep the upgrade additive so an existing v1 outbox remains intact.
        if (!store.indexNames.contains('userId')) store.createIndex('userId', 'userId', { unique: false });
        if (!store.indexNames.contains('status')) store.createIndex('status', 'status', { unique: false });
        if (!store.indexNames.contains('createdAt')) store.createIndex('createdAt', 'createdAt', { unique: false });
      };
      req.onsuccess = function () {
        req.result.onversionchange = function () { req.result.close(); dbPromise = null; };
        resolve(req.result);
      };
      req.onerror = function () { reject(req.error || new Error('无法打开本地同步队列；内容未提交。')); };
      req.onblocked = function () { reject(new Error('请关闭其他博客窗口后重试；内容尚未提交。')); };
    }).catch(function (error) { dbPromise = null; throw error; });
    return dbPromise;
  }

  function transact(mode, action) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, mode);
        var store = tx.objectStore(STORE);
        var value;
        try { value = action(store, tx); }
        catch (error) { try { tx.abort(); } catch (_) {} reject(error); return; }
        tx.oncomplete = function () { resolve(value); };
        tx.onerror = tx.onabort = function () { reject(tx.error || new Error('本地任务保存失败；内容未提交。')); };
      });
    });
  }

  function tasksForUser(userId) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readonly');
        var index = tx.objectStore(STORE).index('userId');
        var req = index.getAll(userId);
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error || new Error('读取本地待办失败。')); };
      });
    });
  }

  function withTask(id, mutate) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readwrite');
        var store = tx.objectStore(STORE);
        var value = null;
        var req = store.get(id);
        req.onsuccess = function () {
          try { value = mutate(req.result || null, store); }
          catch (error) { try { tx.abort(); } catch (_) {} reject(error); }
        };
        tx.oncomplete = function () { resolve(value); };
        tx.onerror = tx.onabort = function () { reject(tx.error || new Error('本地任务更新失败。')); };
      });
    });
  }

  function getTask(id) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var req = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error || new Error('读取本地任务失败。')); };
      });
    });
  }

  function putTask(task) { return transact('readwrite', function (store) { store.put(task); }); }

  function updateTask(id, patch) {
    return withTask(id, function (task, store) {
      if (!task) return null;
      Object.assign(task, patch);
      store.put(task);
      return task;
    });
  }

  function claimMatches(current, task) {
    // The per-claim token is the fence. Lease expiry makes a claim eligible for
    // atomic takeover, but does not invalidate it until another transaction
    // actually replaces the token.
    return !!current && current.status === 'processing' && current.lockId === task.lockId;
  }

  function mutateClaim(task, mutate) {
    return withTask(task.id, function (current, store) {
      if (!claimMatches(current, task)) return false;
      return mutate(current, store);
    });
  }

  function lostClaimError() {
    var error = new Error('同步任务已由其他窗口接管。');
    error.pwaClaimLost = true;
    return error;
  }

  function renewClaim(task) {
    return mutateClaim(task, function (current, store) {
      current.leaseUntil = Date.now() + LEASE_MS;
      current.updatedAt = Date.now();
      store.put(current);
      return current.leaseUntil;
    });
  }

  function startClaimHeartbeat(task) {
    var stopped = false;
    var timer = null;
    async function renew() {
      if (stopped) return;
      try {
        var leaseUntil = await renewClaim(task);
        if (!leaseUntil) { task.claimLost = true; return; }
        task.leaseUntil = leaseUntil;
      } catch (_) {
        // A transient IndexedDB error is not itself proof that the lease was
        // stolen. Retry while the last known lease is still valid.
        if (Date.now() >= Number(task.leaseUntil || 0)) { task.claimLost = true; return; }
      }
      if (!stopped) timer = setTimeout(renew, LEASE_RENEW_MS);
    }
    timer = setTimeout(renew, LEASE_RENEW_MS);
    return function stop() { stopped = true; clearTimeout(timer); };
  }

  function sessionNow(userId) {
    if (userId && userId.indexOf('github:') === 0) {
      return window.GitHubMedia ? window.GitHubMedia.session() : Promise.resolve(null);
    }
    if (!window.Auth || typeof window.Auth.session !== 'function') return Promise.resolve(null);
    return window.Auth.session().catch(function () { return null; });
  }

  function defer(message) {
    var error = new Error(message || '等待原账号登录后继续同步。');
    error.pwaDefer = true;
    return error;
  }

  async function assertOwner(task) {
    // getSession reads the locally persisted session. Do not add an auth network
    // round-trip ahead of queued work; the actual Supabase request validates it.
    var session = await sessionNow(task.userId);
    var user = session && session.user;
    if (!user || user.id !== task.userId) throw defer('请使用创建此任务的原账号登录后继续同步。');
    return user;
  }

  async function assertClaim(task) {
    if (pageLeaving) throw defer('页面已切换，上传将在新页面继续。');
    if (task.claimLost) throw lostClaimError();
    // Renew transactionally before each network side effect. If the lease
    // expired but no other tab took over, the same fenced owner can continue;
    // if takeover already happened, the token check rejects this operation.
    var leaseUntil = await renewClaim(task);
    if (!leaseUntil) {
      task.claimLost = true;
      throw lostClaimError();
    }
    task.leaseUntil = leaseUntil;
  }

  function isTransient(error) {
    var status = Number(error && (error.status || error.statusCode));
    if (status) return status === 408 || status === 425 || status === 429 || status >= 500;

    // Supabase/PostgreSQL errors often have a SQLSTATE code but no HTTP status.
    // Treat validation, authorization, and constraint errors as permanent instead
    // of retrying them forever; connection/resource SQLSTATE classes can recover.
    var code = String(error && error.code || '').toUpperCase();
    if (code) {
      if (/^(08|53|57|58)/.test(code) || /^PGRST00[0-3]$/.test(code)) return true;
      return false;
    }

    if (!navigator.onLine) return true;
    // Fetch TypeErrors, DNS failures, aborted connections, and status-less
    // transport errors are retryable. Unknown status-less errors are kept too.
    return true;
  }

  function restoreFile(file, metadata) {
    metadata = metadata || {};
    if (!file) return file;
    if (typeof File !== 'undefined' && file instanceof File) return file;
    if (typeof File === 'undefined') return file;
    try {
      return new File([file], metadata.fileName || file.name || 'upload.bin', {
        type: metadata.fileType || file.type || 'application/octet-stream',
        lastModified: metadata.lastModified || Date.now()
      });
    } catch (_) { return file; }
  }

  function messageOf(error, stage) {
    var text = error && (error.message || error.error_description || error.details);
    text = String(text || '同步失败');
    if (Number(error && (error.status || error.statusCode)) === 402 || /exceed_storage_size_quota|Service for this project is restricted/i.test(text)) return 'Supabase 存储超额限制尚未解除；内容已存本机，恢复后请重试。';
    if (/load failed|failed to fetch|networkerror|network request failed|aborterror|operation was aborted|signal is aborted/i.test(text)) {
      return (stage ? stage + '：' : '') + '网络请求失败或超时，待办保留，可重试。';
    }
    if (error && error.name === 'QuotaExceededError') return '设备空间不足；内容仍保存在待办中，请释放空间后重试。';
    if ([401, 403].includes(Number(error && (error.status || error.statusCode))) || String(error && error.code) === '42501' || /permission|rls|row.level|not allowed|forbidden/i.test(text)) {
      var code = error && (error.code || error.status || error.statusCode);
      return (stage ? stage + '：' : '') + 'Supabase 拒绝了此操作' + (code ? '（' + code + '）' : '') + '。';
    }
    if (/invalid|malformed|22023|validation/i.test(text)) return '服务端未接受这项内容；原内容保留，可修改后重试或撤销。';
    return text.length > 140 ? text.slice(0, 137) + '…' : text;
  }

  function isDuplicate(error) {
    return String(error && (error.code || error.status || '')).indexOf('23505') >= 0 ||
      /duplicate key|already exists/i.test(String(error && error.message || ''));
  }

  async function insertIdempotent(table, payload, select) {
    var inserted = await blogSupabase.from(table).insert(payload).select(select || '*').single();
    if (!inserted.error) return inserted.data;
    if (!isDuplicate(inserted.error) || !payload.id) throw inserted.error;
    var existing = await blogSupabase.from(table).select(select || '*').eq('id', payload.id).single();
    if (existing.error) throw inserted.error;
    return existing.data;
  }

  function workerScriptURL() {
    if (workerURL) return workerURL;
    var script = Array.prototype.find.call(document.scripts, function (s) { return /\/pwa-sync\.js(?:\?|$)/.test(s.src); });
    var url = script ? new URL('image-compress.worker.js', script.src) : new URL('/js/image-compress.worker.js', location.origin);
    if (script) url.search = new URL(script.src).search;
    workerURL = url.href;
    return workerURL;
  }

  function prepareImage(file) {
    if (!file || !/^image\//i.test(file.type) || /image\/(?:gif|svg\+xml)/i.test(file.type) ||
        !window.Worker || !window.createImageBitmap || !window.OffscreenCanvas) return Promise.resolve(null);
    return new Promise(function (resolve) {
      var worker;
      try { worker = new Worker(workerScriptURL()); } catch (_) { resolve(null); return; }
      var done = false;
      var timer = setTimeout(function () { if (done) return; done = true; worker.terminate(); resolve(null); }, 45000);
      worker.onmessage = function (event) {
        if (done) return;
        done = true; clearTimeout(timer); worker.terminate();
        var data = event.data || {};
        if (data.preserveOriginal) { resolve({ original: file, preview: null }); return; }
        if (!data.original && !data.preview) { resolve(null); return; }
        try {
          var name = String(file.name || 'image').replace(/\.[^.]+$/, '.webp');
          resolve({
            original: data.original ? new File([data.original], name, { type: 'image/webp', lastModified: file.lastModified || Date.now() }) : file,
            preview: data.preview ? new File([data.preview], 'preview-' + name, { type: 'image/webp' }) : null
          });
        } catch (_) { resolve(null); }
      };
      worker.onerror = function () { if (done) return; done = true; clearTimeout(timer); worker.terminate(); resolve(null); };
      try { worker.postMessage({ file: file }); } catch (_) { done = true; clearTimeout(timer); worker.terminate(); resolve(null); }
    });
  }

  async function uploadMedia(file, operationId, task) {
    await assertClaim(task);
    await assertOwner(task);
    progress(task, '正在压缩图片');
    var pair = await prepareImage(file);
    if (!pair && file && /^image\//i.test(file.type) && !/image\/(?:gif|svg\+xml)/i.test(file.type) &&
        window.Admin && typeof window.Admin.compressImage === 'function') {
      try { pair = await window.Admin.compressImage(file); } catch (_) { pair = null; }
    }
    await assertClaim(task);
    await assertOwner(task);
    progress(task, '正在上传文件');
    return window.Admin.uploadMedia(file, function (event) { progress(task, '正在上传文件', event); }, {
      operationId: operationId,
      expectedUserId: task.userId,
      assertActive: function () { return assertClaim(task); },
      compressedPair: pair || undefined,
      skipCompression: true
    });
  }

  async function uploadEntries(task, entries) {
    var urls = [];
    for (var i = 0; i < entries.length; i++) {
      var item = entries[i];
      if (typeof item === 'string') { urls.push(item); continue; }
      if (item && item.url && !/^blob:/i.test(item.url)) { urls.push(item.url); continue; }
      if (!item || !item.file) {
        if (item && item.url) throw Object.assign(new Error('本机附件原件不可读取。'), {status: 400});
        continue;
      }
      var operationId = item.operationId || (task.id + '-' + i);
      var file = restoreFile(item.file, item);
      var uploaded;
      // New moments use the public visibility default; older drafts may carry a stale false flag.
      var publicCreate = task.type === 'moment.create' &&
        (!task.payload.moment.visibility || task.payload.moment.visibility === 'public') &&
        window.BLOG_MEDIA_BACKEND === 'github-pages' && window.Admin.publicMediaType &&
        window.Admin.publicMediaType(file);
      if (item.publicMedia || publicCreate) {
        progress(task, '正在处理并上传附件');
        uploaded = await window.Admin.uploadPublicMedia(file, {
          operationId: operationId, expectedUserId: task.userId,
          onStage: function (stage) { progress(task, stage); },
          assertActive: function () { return assertClaim(task); }
        });
      } else {
        uploaded = await uploadMedia(file, operationId, task);
      }
      var url = uploaded && (uploaded.public_url || uploaded.publicUrl) || uploaded;
      urls.push(url);
      entries[i] = Object.assign({}, item, { url: url, operationId: operationId });
      // Save URLs into the exact nested media array before attempting the next upload.
      var mediaPath = task.type === 'moment.create' ? task.payload.moment.media : task.payload.media;
      if (mediaPath) mediaPath[i] = entries[i];
      var persisted = await mutateClaim(task, function (current, store) {
        current.payload = task.payload;
        current.updatedAt = Date.now();
        store.put(current);
        return current;
      });
      if (!persisted) { task.claimLost = true; throw lostClaimError(); }
    }
    if (window.BLOG_MEDIA_BACKEND === 'github-pages') {
      progress(task, '正在等待 Pages 部署');
      for (var url of urls) await window.GitHubMedia.published(url);
    }
    return urls;
  }

  async function execute(task) {
    await assertClaim(task);
    await assertOwner(task);
    var p = task.payload || {};
    var result;
    if ((task.type === 'repository.media') !== (task.userId.indexOf('github:') === 0)) throw new Error('同步任务账号类型不匹配。');
    switch (task.type) {
      case 'repository.media': {
        progress(task, '正在处理媒体');
        result = p.uploaded;
        if (!result) {
          result = await window.GitHubMedia.upload(restoreFile(p.file, p), {
            operationId: task.id, expectedUserId: task.userId,
            assertActive: function () { return assertClaim(task); },
            onUploadProgress: function (event) { progress(task, '正在上传到仓库', event); }
          });
          p.uploaded = result;
          if (!await mutateClaim(task, function (current, store) { current.payload = p; store.put(current); return true; })) throw lostClaimError();
        }
        progress(task, '正在等待 Pages 部署');
        await window.GitHubMedia.published(result.public_url);
        break;
      }
      case 'moment.create': {
        var draft = p.moment;
        var media = await uploadEntries(task, draft.media || []);
        progress(task, '正在保存动态');
        await assertClaim(task);
        await assertOwner(task);
        result = await insertIdempotent('moments', {
          id: draft.id, user_id: task.userId, content: draft.content || '', media: media,
          location: draft.location || null, created_at: draft.created_at
        }, '*');
        break;
      }
      case 'moment.update': {
        var updateMedia = await uploadEntries(task, p.media || []);
        progress(task, '正在保存修改');
        await assertClaim(task);
        await assertOwner(task);
        var changes = { content: p.content || '', media: updateMedia, updated_at: p.updated_at };
        if (p.locationDirty) changes.location = p.location || null;
        var update = await blogSupabase.from('moments').update(changes).eq('id', p.id).select('*').single();
        if (update.error) throw update.error;
        result = update.data;
        break;
      }
      case 'moment.delete': {
        await assertClaim(task);
        await assertOwner(task);
        var deleted = await blogSupabase.from('moments').delete().eq('id', p.id);
        if (deleted.error) throw deleted.error;
        result = true;
        break;
      }
      case 'moment.visibility': {
        await assertClaim(task);
        await assertOwner(task);
        var visibility = await blogSupabase.from('moments').update(p.values).eq('id', p.id);
        if (visibility.error) throw visibility.error;
        result = true;
        break;
      }
      case 'moment.like':
      case 'comment.like': {
        var isComment = task.type === 'comment.like';
        var table = isComment ? 'moment_comment_likes' : 'moment_likes';
        var col = isComment ? 'comment_id' : 'moment_id';
        var targetId = isComment ? p.commentId : p.momentId;
        await assertClaim(task);
        await assertOwner(task);
        var like = p.liked
          ? await blogSupabase.from(table).upsert((function () { var row = { user_id: task.userId }; row[col] = targetId; return row; })(), { onConflict: col + ',user_id' })
          : await blogSupabase.from(table).delete().eq(col, targetId).eq('user_id', task.userId);
        if (like.error) throw like.error;
        result = true;
        break;
      }
      case 'comment.create': {
        await assertClaim(task);
        await assertOwner(task);
        result = await insertIdempotent('moment_comments', p.comment,
          'id, moment_id, content, created_at, user_id, parent_id, profiles(display_name, username, avatar_url)');
        break;
      }
      case 'comment.delete': {
        await assertClaim(task);
        await assertOwner(task);
        var commentDelete = await blogSupabase.from('moment_comments').delete().eq('id', p.id);
        if (commentDelete.error) throw commentDelete.error;
        result = true;
        break;
      }
      case 'profile.update':
        await assertClaim(task);
        await assertOwner(task);
        result = await window.Profile.update(task.userId, p.values);
        break;
      case 'profile.avatar': {
        var avatarFile = restoreFile(p.file, p);
        await assertClaim(task);
        var avatarPair = await prepareImage(avatarFile);
        if (!avatarPair && avatarFile && /^image\//i.test(avatarFile.type) && !/image\/(?:gif|svg\+xml)/i.test(avatarFile.type) &&
            window.Admin && typeof window.Admin.compressImage === 'function') {
          try { avatarPair = await window.Admin.compressImage(avatarFile); } catch (_) { avatarPair = null; }
        }
        await assertClaim(task);
        await assertOwner(task);
        result = await window.Profile.uploadAvatar(task.userId, avatarPair && (avatarPair.original || avatarPair.preview) || avatarFile, {
          operationId: task.id, cacheVersion: task.id, skipCompression: true, expectedUserId: task.userId,
          onUploadProgress: function (event) { progress(task, '正在上传头像', event); }
        });
        break;
      }
      case 'profile.github': {
        await assertClaim(task);
        var response = await fetch('https://api.github.com/users/' + encodeURIComponent(p.username));
        if (!response.ok) {
          var ghError = new Error(response.status === 404 ? '没有找到该 GitHub 用户。' : 'GitHub 暂时无法响应。');
          ghError.status = response.status;
          throw ghError;
        }
        var gh = await response.json();
        await assertClaim(task);
        await assertOwner(task);
        result = await window.Profile.update(task.userId, {
          github_username: p.username, github_avatar_url: gh.avatar_url || null, avatar_url: gh.avatar_url || null
        });
        break;
      }
      default: throw new Error('不支持的本地同步任务：' + task.type);
    }
    return result;
  }

  function schedule(delay) {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(function () { flush(); }, Math.max(300, delay || 500));
  }

  function claimNext(userId) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var now = Date.now();
        var tx = db.transaction(STORE, 'readwrite');
        var store = tx.objectStore(STORE);
        var req = store.index('userId').getAll(userId);
        var claimed = null;
        var nextAt = 0;
        req.onsuccess = function () {
          var tasks = (req.result || []).sort(function (a, b) { return a.createdAt - b.createdAt; });
          var blockedCreate = false;
          for (var i = 0; i < tasks.length; i++) {
            var task = tasks[i];
            // A new text post has its own ID and no dependency on a stalled upload.
            if (blockedCreate && (task.type !== 'moment.create' || (task.payload.moment.media || []).length)) continue;
            if (task.status === 'failed') continue;
            if (task.status === 'processing' && Number(task.leaseUntil || 0) > now) {
              if (!nextAt || task.leaseUntil < nextAt) nextAt = task.leaseUntil;
              if (task.type !== 'moment.create') break;
              blockedCreate = true;
              continue;
            }
            if (task.status !== 'queued' && task.status !== 'processing') continue;
            if (task.status === 'queued' && Number(task.nextAttemptAt || 0) > now) {
              if (!nextAt || task.nextAttemptAt < nextAt) nextAt = task.nextAttemptAt;
              if (task.type !== 'moment.create') break;
              blockedCreate = true;
              continue;
            }
            // Expired leases are reclaimed directly in this read-write
            // transaction. A new per-claim token fences the old tab out.
            task.status = 'processing';
            task.lockId = uuid();
            task.leaseUntil = now + LEASE_MS;
            task.lastError = null;
            task.updatedAt = now;
            store.put(task);
            claimed = task;
            break;
          }
        };
        tx.oncomplete = function () { resolve({ task: claimed, nextAt: nextAt }); };
        tx.onerror = tx.onabort = function () { reject(tx.error || new Error('领取同步任务失败。')); };
      });
    });
  }

  function removeClaimed(task) {
    return mutateClaim(task, function (_current, store) {
      store.delete(task.id);
      return true;
    });
  }

  function failTask(task, error) {
    return mutateClaim(task, function (current, store) {
      var now = Date.now();
      if (error && error.pwaDefer) {
        current.status = 'queued'; current.lockId = null; current.leaseUntil = 0;
        current.nextAttemptAt = 0; current.lastError = null; current.updatedAt = now;
        store.put(current);
        return { deferred: true, retryAt: 0 };
      }
      if (current.type === 'moment.create' || current.type === 'moment.update') {
        store.delete(current.id);
        return { discarded: true, task: current, error: messageOf(error, task.syncStage) };
      }
      current.attempts = (current.attempts || 0) + 1;
      current.lockId = null; current.leaseUntil = 0; current.updatedAt = now;
      if (isTransient(error)) {
        var delay = Math.min(5 * 60 * 1000, 1500 * Math.pow(2, Math.min(current.attempts - 1, 8)));
        current.status = 'queued';
        current.nextAttemptAt = now + delay;
        current.lastError = messageOf(error, task.syncStage);
        store.put(current);
        return { retryAt: current.nextAttemptAt, task: current };
      }
      current.status = 'failed'; current.failedAt = now;
      current.lastError = messageOf(error, task.syncStage);
      store.put(current);
      return { retryAt: 0, task: current, failed: true };
    }).then(function (transition) {
      if (!transition) return 0; // The claim was lost; never overwrite its new owner.
      if (transition.deferred) return 0;
      if (transition.discarded) {
        emit('pwa-sync:discarded', { task: transition.task, error: transition.error });
        if (window.showMobileToast) window.showMobileToast((transition.error || '动态上传或发布失败') + '动态已从此设备删除。');
        return 0;
      }
      if (transition.failed) {
        emit('pwa-sync:failure', { task: transition.task, error: transition.task.lastError });
        notifyFailure(transition.task, transition.task.lastError);
        return 0;
      }
      if (transition.retryAt) {
        emit('pwa-sync:retrying', { task: transition.task, retryAt: transition.retryAt });
        return transition.retryAt;
      }
      return 0;
    });
  }

  async function flushUnlocked(userId) {
    while (!pageLeaving && isActiveUser(userId) && navigator.onLine) {
      var claimed = await claimNext(userId);
      if (!claimed.task) {
        if (claimed.nextAt) schedule(claimed.nextAt - Date.now());
        return;
      }
      var task = claimed.task;
      activeClaims[task.id] = task;
      emit('processing', { task: task });
      var stopHeartbeat = startClaimHeartbeat(task);
      try {
        var result = await execute(task);
        var removed = await removeClaimed(task);
        if (removed) emit('pwa-sync:synced', { task: task, result: result });
      } catch (error) {
        var retryAt = await failTask(task, error);
        if (error && error.pwaDefer) return;
        if (retryAt) schedule(retryAt - Date.now());
      } finally {
        delete activeClaims[task.id];
        stopHeartbeat();
      }
      if (!isActiveUser(userId)) return;
    }
  }

  async function flush() {
    if (pageLeaving || (!activeUserId && !repositoryUserId) || !navigator.onLine || draining) return;
    draining = true;
    try {
      for (var userId of [repositoryUserId, activeUserId].filter(Boolean)) {
        if (navigator.locks && navigator.locks.request) {
          await navigator.locks.request('levia-blog-pwa-outbox:' + userId, { ifAvailable: true }, function (lock) {
            if (lock) return flushUnlocked(userId);
          });
        } else {
          await flushUnlocked(userId); // IDB leases provide the fallback cross-tab claim.
        }
      }
    } catch (error) {
      emit('pwa-sync:queue-error', { error: messageOf(error) });
    } finally { draining = false; }
  }

  function enqueue(userId, type, payload, coalesceKey) {
    if (!userId) return Promise.reject(new Error('请先登录；内容未提交。'));
    return sessionNow(userId).then(function (session) {
      if (!session || !session.user || session.user.id !== userId) {
        throw new Error('当前登录账号已变化；为保护数据，本次操作未保存。');
      }
      if (type === 'repository.media') resumeRepository(userId);
      return enqueueOwned(userId, type, payload, coalesceKey);
    });
  }

  function enqueueOwned(userId, type, payload, coalesceKey) {
    var id = uuid();
    var now = Date.now();
    var task = {
      id: id, userId: userId, type: type, payload: payload,
      coalesceKey: coalesceKey || null, status: 'queued', attempts: 0,
      createdAt: now, updatedAt: now, nextAttemptAt: 0, lastError: null,
      lockId: null, leaseUntil: 0
    };
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readwrite');
        var store = tx.objectStore(STORE);
        var req = store.index('userId').getAll(userId);
        var saved = task;
        req.onsuccess = function () {
          task.createdAt = Math.max(now, (req.result || []).reduce(function (latest, candidate) { return Math.max(latest, candidate.createdAt || 0); }, 0) + 1);
          if (coalesceKey) {
            var existing = (req.result || []).filter(function (candidate) {
              return candidate.type === type && candidate.coalesceKey === coalesceKey && candidate.status !== 'processing';
            }).sort(function (a, b) { return b.createdAt - a.createdAt; })[0];
            if (existing) {
              existing.payload = payload;
              existing.status = 'queued';
              existing.attempts = 0;
              existing.nextAttemptAt = 0;
              existing.lastError = null;
              existing.updatedAt = now;
              existing.lockId = null;
              existing.leaseUntil = 0;
              saved = existing;
            }
          }
          store.put(saved);
        };
        tx.oncomplete = function () {
          emit('pwa-sync:queued', { task: saved });
          schedule(200);
          resolve(saved);
        };
        tx.onerror = tx.onabort = function () {
          var error = tx.error || new Error('本机无法保存待办（可能是存储空间不足）；内容仍留在编辑框中，尚未提交。');
          if (error.name === 'QuotaExceededError') error = new Error('设备本地空间不足；内容仍留在编辑框中，尚未提交。');
          reject(error);
        };
      });
    });
  }

  async function ownsCurrentSession(userId) {
    var session = await sessionNow(userId);
    return !!(session && session.user && session.user.id === userId);
  }

  async function pending(userId) {
    if (!userId || !await ownsCurrentSession(userId)) return [];
    // A read API must never rewrite an expired claim: another tab may already
    // have reclaimed it. claimNext performs expiry handling atomically.
    return (await tasksForUser(userId))
      .filter(function (task) { return task.status === 'queued' || task.status === 'processing'; })
      .sort(function (a, b) { return a.createdAt - b.createdAt; });
  }

  async function failed(userId) {
    if (!userId || !await ownsCurrentSession(userId)) return [];
    return (await tasksForUser(userId)).filter(function (task) { return task.status === 'failed'; });
  }

  async function clearFailedMomentTasks(userId) {
    var tasks = await tasksForUser(userId);
    var stale = tasks.filter(function (task) {
      return (task.type === 'moment.create' || task.type === 'moment.update') &&
        (task.status === 'failed' || task.status === 'queued' && task.lastError);
    });
    return Promise.all(stale.map(function (task) {
      return withTask(task.id, function (current, store) {
        if (!current || current.userId !== userId ||
            (current.type !== 'moment.create' && current.type !== 'moment.update') ||
            !(current.status === 'failed' || current.status === 'queued' && current.lastError)) return null;
        store.delete(task.id);
        return current;
      });
    })).then(function (removed) { return removed.filter(Boolean); });
  }

  async function retry(id) {
    var task = await getTask(id);
    if (!task || !isActiveUser(task.userId) || !await ownsCurrentSession(task.userId) || !isActiveUser(task.userId)) {
      throw new Error('只能恢复当前账号自己的待办。');
    }
    var retried = await withTask(id, function (current, store) {
      if (!current || current.userId !== task.userId ||
          !(current.status === 'failed' || (current.status === 'queued' && current.lastError))) return null;
      current.status = 'queued'; current.attempts = 0; current.nextAttemptAt = 0; current.lastError = null;
      current.failedAt = null; current.lockId = null; current.leaseUntil = 0; current.updatedAt = Date.now();
      store.put(current);
      return current;
    });
    if (!retried) throw new Error('该待办状态已变化，请刷新后重试。');
    delete shownFailures[id]; emit('queued', { task: retried }); schedule(100);
    return retried;
  }

  async function discard(id) {
    var task = await getTask(id);
    if (!task || !isActiveUser(task.userId) || !await ownsCurrentSession(task.userId) || !isActiveUser(task.userId)) {
      throw new Error('只能清理当前账号自己的待办。');
    }
    var discarded = await withTask(id, function (current, store) {
      // Only failed entries are shown as recoverable/discardable. Avoid deleting
      // work another tab has already resumed or is actively sending.
      if (!current || current.userId !== task.userId || current.status !== 'failed') return null;
      store.delete(id);
      return current;
    });
    if (!discarded) throw new Error('该待办状态已变化，请刷新后重试。');
    delete shownFailures[id]; emit('pwa-sync:discarded', { id: id, task: discarded });
    return discarded;
  }

  function notifyFailure(task, message) {
    if (!task || shownFailures[task.id]) return;
    shownFailures[task.id] = true;
    if (window.showMobileToast) {
      window.showMobileToast((message || task.lastError || '同步未完成').replace(/[。！.!]+$/, '') + '。内容仍保存在此设备。');
    }
  }

  function resume(userId) {
    clearTimeout(retryTimer);
    var nextUserId = userId || null;
    if (activeUserId !== nextUserId) {
      shownFailures = Object.create(null);
    }
    activeUserId = nextUserId;
    emit('changed', {});
    if (!activeUserId) { if (repositoryUserId) schedule(100); return; }
    sessionNow().then(function (session) {
      var user = session && session.user;
      if (!user || user.id !== activeUserId) return;
      clearFailedMomentTasks(user.id).then(function (removed) {
        removed.forEach(function (task) { emit('pwa-sync:discarded', { task: task }); });
        if (removed.length && window.showMobileToast) window.showMobileToast('未发布的动态已从本机删除。');
        return failed(user.id);
      }).then(function (tasks) { tasks.forEach(function (task) { notifyFailure(task, task.lastError); }); }).catch(function () {})
        .then(function () { return pending(user.id); }).then(function () { schedule(100); }).catch(function (error) {
        emit('pwa-sync:queue-error', { error: messageOf(error) });
      });
    });
  }

  function resumeRepository(userId) {
    repositoryUserId = userId || null;
    emit('changed', {});
    if (repositoryUserId) schedule(100);
  }

  async function status() {
    var tasks = [];
    for (var userId of [activeUserId, repositoryUserId].filter(Boolean)) {
      if (await ownsCurrentSession(userId)) tasks = tasks.concat(await tasksForUser(userId));
    }
    return tasks.sort(function (a, b) { return a.createdAt - b.createdAt; });
  }

  function resumeAll() {
    sessionNow().then(function (session) { resume(session && session.user && session.user.id); });
    if (window.GitHubMedia) window.GitHubMedia.session().then(function (session) { resumeRepository(session && session.user && session.user.id); }).catch(function () { resumeRepository(null); });
  }

  window.addEventListener('online', resumeAll);
  window.addEventListener('focus', function () { if (activeUserId || repositoryUserId) schedule(150); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) resumeAll(); });
  window.addEventListener('github-publish:auth', resumeAll);
  window.addEventListener('pagehide', function () {
    pageLeaving = true;
    clearTimeout(retryTimer);
    Object.keys(activeClaims).forEach(function (id) {
      mutateClaim(activeClaims[id], function (current, store) {
        current.status = 'queued'; current.lockId = null; current.leaseUntil = 0; current.nextAttemptAt = 0;
        store.put(current); return true;
      }).then(function (released) { if (released) emit('changed', {}); }).catch(function () {});
    });
  });
  window.addEventListener('pageshow', function () { pageLeaving = false; resumeAll(); });
  window.addEventListener('storage', function (event) { if (event.key === 'blog_gh_publish_token') resumeAll(); });
  if (window.Auth && typeof window.Auth.onAuthChange === 'function') {
    window.Auth.onAuthChange(function (_, session) { resume(session && session.user ? session.user.id : null); });
  }

  window.PwaSync = {
    enabled: true,
    enqueue: enqueue,
    pending: pending,
    failed: failed,
    status: status,
    retry: retry,
    discard: discard,
    update: updateTask,
    resume: resume,
    flush: flush,
    prepareImage: prepareImage,
    notifyFailure: notifyFailure,
    on: function (name, callback) { window.addEventListener('pwa-sync:' + name, function (event) { callback(event.detail || {}); }); },
    uuid: uuid
  };
  resumeAll();
})();
