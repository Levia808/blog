'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { check, uid } = require('./schema.cjs');

// Sign only TMDB requests. Do this after generating cache keys.
function tmdbRequest(endpoint, config) {
  const url = new URL('https://api.themoviedb.org/3/' + endpoint);
  check(url.origin === 'https://api.themoviedb.org' && url.pathname.startsWith('/3/'), 'TMDB 请求无效');
  const headers = {};
  if (config.tmdbKey && (!config.tmdb || url.pathname === '/3/configuration')) {
    url.searchParams.set('api_key', config.tmdbKey);
  } else if (config.tmdb) {
    headers.Authorization = 'Bearer ' + config.tmdb;
  }
  return { url: url.href, headers };
}

function valid(values) {
  const { tmdb, tmdbKey } = values;
  check(
    tmdb === undefined ||
      tmdb === null ||
      (typeof tmdb === 'string' && /^[A-Za-z0-9._-]{32,4096}$/.test(tmdb)),
    '请填写完整的读访问令牌，不含 Bearer 前缀。',
  );
  check(
    tmdbKey === undefined || (typeof tmdbKey === 'string' && /^[a-f0-9]{32}$/i.test(tmdbKey)),
    'TMDB API Key 应为 32 位十六进制字符。',
  );
  return { ...(tmdbKey ? { tmdbKey } : {}), ...(tmdb !== undefined ? { tmdb } : {}) };
}

// The private directory is managed by Store (0700). Never write to the site, task DB or media tree.
function settings(config) {
  const allowed =
    !config.fixture && (config.preview ? config.livePreview : /^https:\/\//.test(config.origin));
  if (!allowed) return null;
  const file = path.join(config.directory, 'tmdb-credentials.json');
  const defaults = { tmdb: config.tmdb, tmdbKey: config.tmdbKey };
  let override = {},
    rev = uid(),
    saving = false;
  if (fs.existsSync(file)) {
    const stat = fs.lstatSync(file);
    check(stat.isFile() && !(stat.mode & 0o077) && stat.size < 8192, 'TMDB 私有配置文件权限或格式错误');
    try {
      override = valid(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch {
      throw Error('无法解析 TMDB 私有配置，请核对文件。');
    }
    Object.assign(config, override);
  }
  const status = () => ({
    key: !!config.tmdbKey,
    token: !!config.tmdb,
    custom: !!Object.keys(override).length,
    rev,
  });
  async function save(input, provider, signal) {
    check(!saving && input.rev === rev, '配置已更新或正在保存，请重新打开面板。', 409);
    const reset = input.reset === true;
    const key = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
    const token = typeof input.readToken === 'string' ? input.readToken.trim() : '';
    check(reset || key || token || (input.keyOnly && config.tmdbKey), '请填写 API Key 或读访问令牌。');
    const next = reset
      ? {}
      : valid({
          ...override,
          ...(key ? { tmdbKey: key } : {}),
          ...(input.keyOnly === true ? { tmdb: null } : token ? { tmdb: token } : {}),
        });
    const candidate = { ...defaults, ...next };
    check(reset || candidate.tmdb || candidate.tmdbKey, '请填写可用的 API Key。');
    saving = true;
    try {
      if (!reset) {
        const result = await provider.connection(signal, candidate);
        check(result.status === 'connected', result.message + ' 原配置已保留。', 422);
      }
      signal?.throwIfAborted();
      if (reset) fs.rmSync(file, { force: true });
      else {
        const temp = file + '.' + uid();
        fs.writeFileSync(temp, JSON.stringify(next), { flag: 'wx', mode: 0o600, flush: true });
        try {
          fs.renameSync(temp, file);
        } finally {
          fs.rmSync(temp, { force: true });
        }
      }
      Object.assign(config, candidate);
      override = next;
      rev = uid();
      provider.posters.settings = null;
      return status();
    } finally {
      saving = false;
    }
  }
  return { status, save };
}
module.exports = { settings, tmdbRequest };
