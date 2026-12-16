'use strict';
const { request } = require('./network.cjs');
const { check } = require('./schema.cjs');
function github(token, repo = 'Levia808/blog') {
  check(token && /^[\w.-]+\/[\w.-]+$/.test(repo), '未配置 GitHub 发布凭证');
  return async (endpoint, method = 'GET', json) => {
    const res = await request('https://api.github.com/repos/' + repo + endpoint, ['api.github.com'], {
      method,
      json,
      headers: { Authorization: 'Bearer ' + token },
      timeout: 45000,
      max: 4000000,
    });
    return res.value;
  };
}
async function head(api) {
  return (await api('/git/ref/heads/main')).object.sha;
}
async function publish(api, expected, files, film, assertCurrent) {
  check(expected && expected === (await head(api)), 'GitHub 分支已经变化，请重新审核', 409);
  const catalog = await api('/contents/data/perception-films.json?ref=' + expected);
  const current = JSON.parse(Buffer.from(catalog.content, 'base64')).films.find((f) => f.id === film.id);
  check(
    current &&
      !current.hidden &&
      current.title === film.title &&
      current.year === film.year &&
      current.tmdbId === film.tmdbId,
    '远端影片信息不一致',
    409,
  );
  return commitFiles(api,expected,files,'Film Journal · '+film.id,
    path=>path.startsWith('assets/film-journal/editions/'+film.id+'/'),assertCurrent);
}
async function commitFiles(api,expected,files,message,allowed,assertCurrent) {
  const parent = await api('/git/commits/' + expected);
  const tree = [];
  for (const [path, bytes] of files) {
    check(
      allowed(path) && !path.includes('..'),
      '禁止写入未审核路径',
    );
    const blob = await api('/git/blobs', 'POST', { content: bytes.toString('base64'), encoding: 'base64' });
    tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  const next = await api('/git/trees', 'POST', { tree, base_tree: parent.tree.sha });
  const commit = await api('/git/commits', 'POST', {
    message,
    tree: next.sha,
    parents: [expected],
  });
  assertCurrent();
  try {
    await api('/git/refs/heads/main', 'PATCH', { sha: commit.sha, force: false });
  } catch (error) {
    if ([409, 422].includes(error.remote)) check(false, 'GitHub 并发提交冲突', 409);
    throw error;
  }
  return commit.sha;
}
module.exports = { github, head, publish, commitFiles };
