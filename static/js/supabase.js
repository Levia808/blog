const SUPABASE_URL = 'https://pbmmnnlxjzttukhfgcfu.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_CNu_l6ANMwlLNNLzX0plDQ_c23dbpyp';

var BlogAuth = window.BlogAuth = {
  canPublishMoments(user, profile) {
    if (!user) return false;
    var metadata = user.app_metadata || {};
    var githubUser = metadata.provider === 'github' || Array.isArray(metadata.providers) && metadata.providers.includes('github');
    // A missing profile can mean the profile RPC is temporarily unavailable.
    // Let GitHub users open the composer; Supabase RLS remains authoritative.
    if (!profile) return githubUser;
    if (profile.id !== user.id) return false;
    if (profile.account_status !== 'active') return false;
    return profile.role === 'superadmin' || profile.role === 'author' || githubUser;
  }
};

if (!window.supabase || typeof window.supabase.createClient !== 'function') {
  window.Auth = {
    async user() { return null; },
    async session() { return null; },
    async signUp() { throw new Error('登录服务暂不可用'); },
    async signIn() { throw new Error('登录服务暂不可用'); },
    async signInWithGitHub() { throw new Error('登录服务暂不可用'); },
    async signOut() {},
    async resetPassword() { throw new Error('登录服务暂不可用'); },
    onAuthChange() { return { data: { subscription: { unsubscribe: function () {} } } }; }
  };
  window.Profile = null;
  window.Admin = null;
  window.MediaService = null;
  window.CommentService = null;
} else {

var publicMediaBucket = 'blog-uploads';
var publicMediaTypes = {
  jpg:'image/jpeg', png:'image/png', webp:'image/webp', gif:'image/gif', avif:'image/avif',
  heic:'image/heic', heif:'image/heif', mp4:'video/mp4', webm:'video/webm', mov:'video/quicktime'
};

// Bound requests so a stalled connection can release the outbox and retry.
async function fetchWithDeadline(input, init = {}) {
  const controller = new AbortController();
  const signal = init.signal || input?.signal;
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, {once:true});
  const upload = String(input?.url || input).includes('/storage/v1/object/') && init.method === 'POST';
  const timer = setTimeout(abort, upload ? 180000 : 25000);
  try {
    return await fetch(input, {...init, signal:controller.signal});
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

var blogSupabase = window.blogSupabase || window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: {fetch: fetchWithDeadline},
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
    storage: window.localStorage
  }
});

var Auth = window.Auth = {
  async user() {
    const { data: { user } } = await blogSupabase.auth.getUser();
    return user;
  },

  async session() {
    const { data: { session } } = await blogSupabase.auth.getSession();
    return session;
  },

  async signUp(email, password, displayName) {
    const { data, error } = await blogSupabase.auth.signUp({
      email,
      password,
      options: { data: { display_name: displayName } }
    });
    if (error) throw error;
    return data;
  },

  async signIn(email, password) {
    const { data, error } = await blogSupabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  },

  async signInWithGitHub() {
    // OAuth normally navigates without checking whether the project can serve Auth.
    var controller = new AbortController();
    var timeout = setTimeout(function () { controller.abort(); }, 10000);
    var health;
    var detail = {};
    try {
      health = await fetch(SUPABASE_URL + '/auth/v1/health', {
        headers: { apikey: SUPABASE_ANON_KEY }, cache: 'no-store', signal: controller.signal
      });
      if (!health.ok) detail = await health.json().catch(function () { return {}; });
    } catch (_) {
      throw new Error('暂时无法连接登录服务，请检查网络后重试。');
    } finally { clearTimeout(timeout); }
    if (!health.ok) {
      if (health.status === 402 && /exceed_storage_size_quota/.test(detail && detail.message || '')) {
        throw new Error('登录暂不可用：博客存储超出 Supabase 免费额度，认证服务已受限。请等待管理员恢复服务后重试。');
      }
      throw new Error('登录服务暂不可用（HTTP ' + health.status + '），请稍后重试。');
    }
    var profileUrl = window.location.origin + '/profile/';
    // GitHub Pages 需要 /blog/ 前缀
    if (window.location.hostname === 'levia808.github.io') {
      profileUrl = window.location.origin + '/blog/profile/';
    }
    const { data, error } = await blogSupabase.auth.signInWithOAuth({
      provider: 'github',
      options: {
        scopes: 'read:user user:email',
        redirectTo: profileUrl
      }
    });
    if (error) throw error;
  },

  async signOut() {
    const { error } = await blogSupabase.auth.signOut();
    if (error) throw error;
  },

  async resetPassword(email) {
    var profileUrl = window.location.origin + '/profile/';
    if (window.location.hostname === 'levia808.github.io') {
      profileUrl = window.location.origin + '/blog/profile/';
    }
    const { error } = await blogSupabase.auth.sendPasswordResetEmail(email, {
      redirectTo: profileUrl
    });
    if (error) throw error;
  },

  onAuthChange(callback) {
    return blogSupabase.auth.onAuthStateChange(callback);
  }
};

}
var Profile = window.Profile = {
  publicFields: 'id, username, display_name, bio, avatar_url, github_username, github_avatar_url, website, created_at, updated_at',

  async getOwn(userId) {
    const { data, error } = await blogSupabase.rpc('get_my_profile');
    if (error) throw error;
    var profile = data && data[0];
    return profile && profile.id === userId ? profile : null;
  },

  async get(userId) {
    var currentUser = await Auth.user().catch(function () { return null; });
    if (currentUser && currentUser.id === userId) {
      var own = await blogSupabase.rpc('get_my_profile');
      if (!own.error && own.data && own.data[0]) return own.data[0];
    }
    const { data, error } = await blogSupabase
      .from('profiles')
      .select(this.publicFields)
      .eq('id', userId)
      .single();
    if (error) throw error;
    return data;
  },

  async getByUsername(username) {
    const { data, error } = await blogSupabase
      .from('profiles')
      .select(this.publicFields)
      .eq('username', username)
      .single();
    if (error) return null;
    return data;
  },

  async update(userId, updates) {
    var allowed = [
      'username',
      'display_name',
      'bio',
      'avatar_url',
      'github_username',
      'github_avatar_url',
      'website'
    ];
    var payload = {};
    allowed.forEach(function (field) {
      if (Object.prototype.hasOwnProperty.call(updates, field)) payload[field] = updates[field];
    });
    const { data, error } = await blogSupabase
      .from('profiles')
      .update(payload)
      .eq('id', userId)
      .select(this.publicFields)
      .single();
    if (error) throw error;
    return data;
  },

  async uploadAvatar(userId, file, options) {
    options = options || {};
    async function assertExpectedUser() {
      if (!options.expectedUserId) return;
      var session = await Auth.session().catch(function () { return null; });
      if (!session || !session.user || session.user.id !== options.expectedUserId) {
        var mismatch = new Error('请使用创建此任务的原账号登录后继续同步。');
        mismatch.pwaDefer = true;
        throw mismatch;
      }
    }
    await assertExpectedUser();
    if (!file || !/^image\//i.test(file.type)) {
      throw new Error('请选择图片文件（jpg/png/webp 等）');
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('头像图片不能超过 5 MB');
    }
    var avatarFile = options.compressedFile || file;
    if (!options.skipCompression && !options.compressedFile) {
      var pair = await Admin.compressImage(file);
      avatarFile = pair && (pair.preview || pair.original) || file;
    }
    const fileExt = avatarFile.name.split('.').pop() || 'png';
    const avatarVersion = window.BLOG_MEDIA_BACKEND === 'github-pages' ? '-' + String(options.operationId || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '') : '';
    const filePath = `${userId}/avatar${avatarVersion}.${fileExt}`;

    await assertExpectedUser();
    const { error: uploadError } = await window.BlogStorage
      .from('avatars')
      .upload(filePath, avatarFile, { upsert: true, contentType: avatarFile.type, cacheControl: '3600', onUploadProgress: options.onUploadProgress });

    if (uploadError) {
      if (/permission|policy|RLS|row.?level|not allowed/i.test(uploadError.message || '')) {
        throw new Error('头像上传被拒绝：avatars 存储桶缺少上传权限（RLS），请联系管理员配置');
      }
      throw uploadError;
    }

    const { data: { publicUrl } } = window.BlogStorage
      .from('avatars')
      .getPublicUrl(filePath);

    if (window.BLOG_MEDIA_BACKEND === 'github-pages') await window.GitHubMedia.published(publicUrl);

    /* 同名文件覆盖上传, URL 不变 → 浏览器缓存旧图 → 加时间戳强制刷新 */
    await assertExpectedUser();
    const bustUrl = publicUrl + (publicUrl.indexOf('?') >= 0 ? '&' : '?') + 'v=' + encodeURIComponent(options.cacheVersion || Date.now());
    await this.update(userId, { avatar_url: bustUrl });
    return bustUrl;
  },

  async fetchGitHubAvatar(username) {
    try {
      const res = await fetch(`https://api.github.com/users/${username}`);
      if (!res.ok) return null;
      const gh = await res.json();
      return {
        avatar_url: gh.avatar_url,
        github_username: username
      };
    } catch {
      return null;
    }
  },

  async linkGitHub(userId, githubUsername) {
    const gh = await this.fetchGitHubAvatar(githubUsername);
    if (gh) {
      return this.update(userId, {
        github_username: gh.github_username,
        github_avatar_url: gh.avatar_url,
        avatar_url: gh.avatar_url
      });
    }
    return null;
  }
};

var Admin = window.Admin = {
  async profile() {
    const user = await Auth.user();
    if (!user) return null;
    const { data, error } = await blogSupabase.rpc('get_my_profile');
    if (error) throw error;
    return data && data[0] ? data[0] : null;
  },

  async isAdmin() {
    const profile = await this.profile();
    return Boolean(profile && profile.role === 'superadmin' && profile.account_status === 'active');
  },

  async claimPrimarySuperadmin() {
    const { data, error } = await blogSupabase.rpc('try_claim_primary_superadmin');
    if (error) throw error;
    return Boolean(data);
  },

  // PostgREST applies filtering and pagination to the existing table-valued RPCs.
  async page(kind, { start, size, search, status }) {
    const users = kind === 'users';
    const fields = users ? ['display_name','username','email'] : ['content','post_path','display_name','username'];
    let query = users ? blogSupabase.rpc('admin_list_users') :
      blogSupabase.rpc('admin_list_comments', { p_status: status === 'all' ? null : status });
    if (search) {
      const pattern = JSON.stringify('%' + search.replace(/[\\%_]/g, '\\$&') + '%');
      query = query.or(fields.map(field => field + '.ilike.' + pattern).join(','));
    }
    const {data, error} = await query.order('created_at', {ascending:false}).order('id', {ascending:false})
      .range(start, start + size);
    if (error) throw error;
    return {rows: data.slice(0,size), more: data.length > size};
  },

  async getAllUsers() {
    const { data, error } = await blogSupabase.rpc('admin_list_users');
    if (error) throw error;
    return data || [];
  },

  async getContent(status) {
    const { data, error } = await blogSupabase.rpc('admin_list_content', { p_status: status || null });
    if (error) throw error;
    return data || [];
  },

  async getAllPosts() {
    return this.getContent();
  },

  async getStats() {
    const { data, error } = await blogSupabase.rpc('admin_dashboard_stats');
    if (error) throw error;
    const stats = data;
    if (!stats || ['total_users','total_comments','pending_comments'].some(key =>
      !Number.isSafeInteger(stats[key]) || stats[key] < 0)) throw new Error('统计数据不完整，请重试。');
    return {
      totalUsers: Number(stats.total_users || 0),
      activeUsers: Number(stats.active_users || 0),
      totalComments: Number(stats.total_comments || 0),
      pendingComments: Number(stats.pending_comments || 0),
      openReports: Number.isSafeInteger(stats.open_reports) ? stats.open_reports : null,
      publishedContent: Number(stats.published_content || 0),
      pendingContent: Number(stats.pending_content || 0)
    };
  },

  async getComments(status) {
    const { data, error } = await blogSupabase.rpc('admin_list_comments', { p_status: status || null });
    if (error) throw error;
    return data || [];
  },

  async getReports(status) {
    const { data, error } = await blogSupabase.rpc('admin_list_reports', { p_status: status || null });
    if (error) throw error;
    return data || [];
  },

  async moderateComment(commentId, status, reason) {
    const { data, error } = await blogSupabase.rpc('moderate_comment', {
      p_comment_id: commentId,
      p_status: status,
      p_reason: reason || null
    });
    if (error) throw error;
    return data;
  },

  async updateAccountStatus(userId, status) {
    const { data, error } = await blogSupabase.rpc('admin_update_account_status', {
      p_user_id: userId,
      p_status: status
    });
    if (error) throw error;
    return data;
  },

  async updateRole(userId, role) {
    const { data, error } = await blogSupabase.rpc('superadmin_update_role', {
      p_user_id: userId,
      p_role: role
    });
    if (error) throw error;
    return data;
  },

  /* 超管修改用户头像/昵称: Edge Function (service role 上传 avatars + 更新 profiles) */
  async updateProfileOf(opts) {
    if (window.BLOG_PRIVATE_MEDIA_ONLY && opts.avatarBase64) throw new Error('暂不接收新上传的头像。');
    const { data, error } = await blogSupabase.functions.invoke('admin-update-profile', {
      body: {
        user_id: opts.userId,
        display_name: opts.displayName,
        avatar_base64: opts.avatarBase64 || '',
        avatar_url: opts.avatarUrl || ''
      }
    });
    if (error) {
      if (data && data.error) throw new Error(data.error);
      if (error.context && typeof error.context.text === 'function') {
        try {
          var text = await error.context.text();
          var parsed = JSON.parse(text);
          if (parsed && parsed.error) throw new Error(parsed.error);
        } catch (e) {
          if (e instanceof SyntaxError) { /* 非 JSON */ }
          else throw e;
        }
      }
      throw error;
    }
    if (data && data.error) throw new Error(data.error);
    return data;
  },

  /* 超管查看用户全站行为时间线 */
  async getUserActivity(userId) {
    const { data, error } = await blogSupabase.rpc('admin_list_user_activity', {
      p_user_id: userId
    });
    if (error) throw error;
    return data || [];
  },

  /* 超管新增账号: Edge Function (service_role, email_confirm 免验证) */
  async createUser(opts) {
    const { data, error } = await blogSupabase.functions.invoke('admin-create-user', {
      body: {
        email: opts.email,
        password: opts.password,
        display_name: opts.displayName || '',
        username: opts.username || '',
        role: opts.role || 'user'
      }
    });
    if (error) {
      /* FunctionsHttpError: 从响应体提取函数返回的具体错误 (否则只显示无意义的 FunctionsHttpError) */
      if (data && data.error) throw new Error(data.error);
      if (error.context && typeof error.context.text === 'function') {
        try {
          var text = await error.context.text();
          var parsed = JSON.parse(text);
          if (parsed && parsed.error) throw new Error(parsed.error);
        } catch (e) {
          if (e instanceof SyntaxError) { /* 非 JSON, 走默认 */ }
          else throw e;
        }
      }
      throw error;
    }
    if (data && data.error) throw new Error(data.error);
    return data;
  },

  async getAuditLogs(limit) {
    const { data, error } = await blogSupabase.rpc('admin_list_audit_logs', { p_limit: limit || 100 });
    if (error) throw error;
    return data || [];
  },

  async getMedia() {
    const { data, error } = await blogSupabase.rpc('admin_list_media');
    if (error) throw error;
    return data || [];
  },

  async registerMedia(filePath, file, publicUrl, metadata) {
    const { data, error } = await blogSupabase.rpc('register_media_asset', {
      p_storage_path: filePath,
      p_file_name: file.name,
      p_mime_type: file.type,
      p_size_bytes: file.size,
      p_public_url: publicUrl,
      p_metadata: metadata || {}
    });
    if (error) throw error;
    return data;
  },

  async deleteMedia(mediaId) {
    // 1. 查记录取 storage 路径
    const { data: rec, error: e1 } = await blogSupabase
      .from('media_assets')
      .select('id, storage_bucket, storage_path, public_url')
      .eq('id', mediaId)
      .maybeSingle();
    if (e1) throw e1;
    // 2. 用 Storage API 删除文件 (禁止直接删 storage 表, 含 preview 副本)
    if (rec && rec.storage_path) {
      var removePaths = [rec.storage_path];
      var slash = rec.storage_path.lastIndexOf('/');
      if (slash > 0) {
        removePaths.push(rec.storage_path.slice(0, slash + 1) + 'preview-' + rec.storage_path.slice(slash + 1));
      }
      var currentBucket = rec.storage_bucket === publicMediaBucket;
      var storage = currentBucket || /\/storage\/v1\/object\/public\/media\//.test(rec.public_url || '') ? blogSupabase.storage : window.BlogStorage;
      const { error: e2 } = await storage.from(currentBucket ? publicMediaBucket : 'media').remove(currentBucket ? [rec.storage_path] : removePaths);
      if (e2) throw e2;
    }
    // 3. 删除媒体记录 (storage 文件已删, RPC 无副作用)
    const { data, error } = await blogSupabase.rpc('admin_delete_media', { p_media_id: mediaId });
    if (error) throw error;
    return Boolean(data);
  },

  /* ── 瑞士极简确认弹窗 (替代原生 confirm — 某些环境原生 confirm 被禁用导致删除失效) ── */
  confirmDialog(options) {
    return new Promise(function (resolve) {
      var overlay = document.createElement('div');
      overlay.className = 'moment-vis-overlay';
      overlay.innerHTML =
        '<div class="moment-vis-panel mv-confirm-panel">' +
          '<div class="mv-head"><span class="mono mv-title">' + String(options.title || '确认操作') + '</span></div>' +
          '<div class="mv-confirm-body">' + String(options.message || '确定执行此操作？') + '</div>' +
          '<div class="mv-foot">' +
            '<button type="button" class="mv-cancel" data-cf-no>取消</button>' +
            '<button type="button" class="mv-save' + (options.danger ? ' mv-danger' : '') + '" data-cf-yes>' + String(options.confirmText || '确认') + '</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(overlay);
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { overlay.classList.add('show'); });
      });
      function done(result) {
        overlay.classList.remove('show');
        setTimeout(function () { overlay.remove(); }, 240);
        resolve(result);
      }
      overlay.addEventListener('click', function (e) {
        if (e.target === overlay) { done(false); return; }
        if (e.target.closest('[data-cf-no]')) { done(false); return; }
        if (e.target.closest('[data-cf-yes]')) { done(true); return; }
      });
    });
  },

  /* HDR/gain-map images keep their source bytes; Canvas WebP cannot preserve them. */
  async compressImage(file) {
    if (!file || !file.type.startsWith('image/')) return Promise.resolve(file);
    if (!window.MediaPolicy || await window.MediaPolicy.preserveOriginal(file)) return file;
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      var timer = setTimeout(finish, 8000);
      function finish(result) {
        clearTimeout(timer);
        img.onload = img.onerror = null;
        URL.revokeObjectURL(url);
        resolve(result || file);
      }
      img.onload = async function () {
        try {
          var nw = img.naturalWidth, nh = img.naturalHeight;
          function render(maxW, quality) {
            var dimensions = window.MediaPolicy.dimensions(nw, nh, maxW);
            var w = dimensions[0], h = dimensions[1];
            var canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            return new Promise(function (done) {
              canvas.toBlob(function (blob) { done(blob && blob.type === 'image/webp' ? blob : null); }, 'image/webp', quality);
            });
          }
          var blobs = await Promise.all([render(2560, 0.88), render(600, 0.7)]);
          var name = file.name.replace(/\.[^.]+$/, '.webp');
          if (!blobs[0] && !blobs[1]) { finish(file); return; }
          finish({
            original: blobs[0] && blobs[0].size < file.size ? new File([blobs[0]], name, { type: 'image/webp' }) : file,
            preview: blobs[1] ? new File([blobs[1]], 'preview-' + name, { type: 'image/webp' }) : null
          });
        } catch (_) { finish(file); }
      };
      img.onerror = function () { finish(file); };
      img.src = url;
    });
  },

  publicMediaType(file) {
    const type = file.type.toLowerCase();
    if (type === 'image/jpg') return 'image/jpeg';
    if (/^image\/(?:x-)?hei[cf](?:-sequence)?$/.test(type)) return 'image/' + type.match(/hei[cf]/)[0];
    if (Object.values(publicMediaTypes).includes(type)) return type;
    if (type && type !== 'application/octet-stream') return '';
    const extension = file.name.split('.').pop().toLowerCase();
    return Object.hasOwn(publicMediaTypes, extension) ? publicMediaTypes[extension] : extension === 'jpeg' ? 'image/jpeg' : '';
  },

  isPublicMediaUrl(url) {
    return String(url).startsWith(SUPABASE_URL + '/storage/v1/object/public/' + publicMediaBucket + '/');
  },

  async publicMediaUsage() {
    const {data, error} = await blogSupabase.rpc('blog_public_media_usage');
    if (error) throw error;
    return Number(data);
  },

  async uploadPublicMedia(file, options = {}) {
    const mime = this.publicMediaType(file);
    if (!mime) throw new Error('请选择 JPG、PNG、WebP、GIF、AVIF、HEIC、HEIF 或 MP4、WebM、MOV 文件。');
    if (!file.size || file.size > 25 * 1024 * 1024) throw new Error('单个文件上限 25 MiB。请先压缩或缩短视频后重试。');
    options.onStage?.('验证上传身份');
    const session = await window.Auth.session();
    const owner = options.expectedUserId || session?.user?.id;
    const assertOwner = async () => {
      if (options.assertActive) await options.assertActive();
      if (!owner || (await window.Auth.session())?.user?.id !== owner) throw new Error('请用原账号登录后重试。');
    };
    await assertOwner();
    const {data: profile, error: profileError} = await blogSupabase.rpc('get_my_profile');
    if (profileError) throw profileError;
    if (!BlogAuth.canPublishMoments(session?.user, profile?.[0])) {
      throw new Error('请使用已关联 GitHub 且状态正常的账号发布动态附件。');
    }
    const source = file.type === mime ? file : new File([file], file.name, {type:mime});
    let upload = source;
    if (mime.startsWith('image/')) {
      options.onStage?.('压缩图片');
      const pair = await this.compressImage(source).catch(() => source);
      if (pair.original && pair.original.size < source.size) upload = pair.original;
    }
    const extension = Object.keys(publicMediaTypes).find(key => publicMediaTypes[key] === upload.type);
    const id = options.operationId || crypto.randomUUID();
    if (!/^[a-z0-9_-]{1,100}$/i.test(id)) throw new Error('上传任务编号无效。');
    const path = owner + '/' + id + '.' + extension;
    const storage = blogSupabase.storage.from(publicMediaBucket);
    const register = () => blogSupabase.rpc('register_blog_public_media', {p_path:path, p_file_name:file.name});
    await assertOwner();
    options.onStage?.('检查媒体空间');
    if (await this.publicMediaUsage() + upload.size > 750000000) {
      const previous = await register();
      if (!previous.error) return previous.data;
      throw new Error('公开媒体已达到站点储存预算。请在后台清理不用的文件后重试。');
    }
    await assertOwner();
    options.onStage?.('读取本机附件');
    // Send bytes directly rather than re-streaming an IndexedDB-backed File as multipart.
    let bytes;
    try {
      bytes = await upload.arrayBuffer();
    } catch (_) {
      throw Object.assign(new Error('本机附件无法读取，待办仍保留。'), {status:422});
    }
    await assertOwner();
    options.onStage?.('上传图片或视频');
    const {error} = await storage.upload(path, bytes, {upsert:false, contentType:upload.type, cacheControl:'3600'});
    // A retry may be completing registration after Storage already accepted the bytes.
    if (error && Number(error.statusCode || error.status) !== 409 && !/^(?:Duplicate|KeyAlreadyExists)$/i.test(error.error || '')) throw error;
    await assertOwner();
    options.onStage?.('登记附件');
    const result = await register();
    if (result.error) throw result.error;
    return result.data;
  },

  async uploadMedia(file, onProgress, options) {
    options = options || {};
    var user = await Auth.user();
    if (!user) throw new Error('请先登录');
    async function assertExpectedUser() {
      if (options.assertActive) await options.assertActive();
      if (!options.expectedUserId) return;
      var session = await Auth.session().catch(function () { return null; });
      if (!session || !session.user || session.user.id !== options.expectedUserId) {
        var mismatch = new Error('请使用创建此任务的原账号登录后继续同步。');
        mismatch.pwaDefer = true;
        throw mismatch;
      }
    }
    if (options.expectedUserId && user.id !== options.expectedUserId) {
      var mismatch = new Error('请使用创建此任务的原账号登录后继续同步。');
      mismatch.pwaDefer = true;
      throw mismatch;
    }
    if (!file || !(/^((image|video|audio|font)\/)/i.test(file.type) || /\.(ttf|otf|woff2?|eot)$/i.test(file.name))) {
      throw new Error('仅支持图片、视频、音频或字体文件（ttf/otf/woff/woff2）');
    }
    if (file.size > 100 * 1024 * 1024) {
      throw new Error('媒体文件不能超过 100 MB');
    }
    /* 图片双版本 (原图 + 预览), 预览文件名约定 preview- 前缀供前端推导 */
    var uploadFile = file;
    var previewFile = null;
    var isImage = file.type.startsWith('image/');
    if (isImage && options.compressedPair) {
      uploadFile = options.compressedPair.original || file;
      previewFile = options.compressedPair.preview || null;
    } else if (isImage && !options.skipCompression) {
      var pair = await this.compressImage(file);
      if (pair && pair.original) {
        uploadFile = pair.original;
        previewFile = pair.preview;
      }
    }
    var safeName = uploadFile.name.replace(/[^\w.\-]+/g, '-').replace(/^-+|-+$/g, '');
    var stableId = options.operationId ? String(options.operationId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 100) : null;
    var filePath = user.id + '/' + (stableId ? 'pwa/' + stableId + '-' : Date.now() + '-') + safeName;
    var storage = window.BlogStorage.from('media');
    var previewPath;
    if (previewFile) {
      var slash = filePath.lastIndexOf('/');
      previewPath = filePath.slice(0, slash + 1) + 'preview-' + filePath.slice(slash + 1);
    }
    await assertExpectedUser();
    var uploadOptions = {
      upsert: !!stableId,
      contentType: uploadFile.type,
      cacheControl: '3600',
      onUploadProgress: onProgress || undefined
    };
    var batch = [{ path: filePath, file: uploadFile, options: uploadOptions }];
    if (previewFile) batch.push({ path: previewPath, file: previewFile, options: { upsert: !!stableId } });
    var upload = storage.uploadBatch ? await storage.uploadBatch(batch, { onUploadProgress: onProgress, assertActive: options.assertActive }) : await storage.upload(filePath, uploadFile, uploadOptions);
    if (upload.error) throw upload.error;
    /* 预览图上传 (不注册媒体库记录) */
    if (previewFile && !storage.uploadBatch) {
      try {
        await assertExpectedUser();
        var previewUpload = await window.BlogStorage.from('media').upload(previewPath, previewFile, {
          upsert: !!stableId,
          contentType: 'image/webp',
          cacheControl: '3600'
        });
        if (previewUpload.error && stableId) throw previewUpload.error;
      } catch (previewError) {
        if (stableId) throw previewError;
        /* Existing non-PWA behavior treats previews as best-effort. */
      }
    }
    var publicUrl = storage.getPublicUrl(filePath).data.publicUrl;
    if (storage.provider === 'github-pages') return { public_url: publicUrl, storage_path: filePath, storage_bucket: 'media', file_name: uploadFile.name, mime_type: uploadFile.type, size_bytes: uploadFile.size, source: 'github' };
    try {
      await assertExpectedUser();
      return await this.registerMedia(filePath, uploadFile, publicUrl, stableId ? { operation_id: stableId } : undefined);
    } catch (error) {
      // Keep deterministic PWA objects: retries can upsert and finish registration safely.
      if (!stableId) await window.BlogStorage.from('media').remove(previewFile ? [filePath, previewPath] : [filePath]).catch(function () {});
      throw error;
    }
  }
};

window.MediaService = Admin;

var Comments = window.CommentService = {
  async list(postPath) {
    var result = await blogSupabase
      .from('comments')
      .select('id, content, created_at, updated_at, user_id, parent_id, moderation_status, profiles!comments_user_id_fkey(display_name, username, avatar_url)')
      .eq('post_path', postPath)
      .order('created_at', { ascending: true });
    if (result.error) throw result.error;
    return result.data || [];
  },

  async create(postPath, content, parentId) {
    var user = await Auth.user();
    if (!user) throw new Error('请先登录后再发表评论');
    var payload = { post_path: postPath, content: content, user_id: user.id };
    if (parentId) payload.parent_id = parentId;
    var result = await blogSupabase
      .from('comments')
      .insert(payload)
      .select('id, content, created_at, updated_at, user_id, parent_id, moderation_status, profiles!comments_user_id_fkey(display_name, username, avatar_url)')
      .single();
    if (result.error) throw result.error;
    return result.data;
  },

  async update(commentId, content) {
    var result = await blogSupabase
      .from('comments')
      .update({ content: content })
      .eq('id', commentId)
      .select('id, content, created_at, updated_at, user_id, moderation_status, profiles!comments_user_id_fkey(display_name, username, avatar_url)')
      .single();
    if (result.error) throw result.error;
    return result.data;
  },

  async remove(commentId) {
    var result = await blogSupabase
      .from('comments')
      .delete()
      .eq('id', commentId);
    if (result.error) throw result.error;
    return true;
  },

  async report(commentId, reason) {
    var result = await blogSupabase.rpc('report_comment', {
      p_comment_id: commentId,
      p_reason: reason
    });
    if (result.error) throw result.error;
    return Boolean(result.data);
  }
};
