async function readCatalog(api) {
  try {
    const file = await api.ghFetch(api.path, { cache: 'no-store' });
    return { source: JSON.parse(api.base64Decode(file.content)), sha: file.sha };
  } catch (error) {
    const limited = error.status === 429 || (error.status === 403 && /rate limit/i.test(error.message));
    const repo = api.path?.match(/^\/repos\/([\w.-]+\/[\w.-]+)\/contents\/data\/(perception(?:-films)?\.json)$/);
    if (!limited || !repo || api.getGhToken()) throw error;
    // Public raw files do not consume the anonymous Contents API quota.
    const response = await fetch('https://raw.githubusercontent.com/' + repo[1] + '/main/data/' + repo[2], {
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error('暂时无法读取公开收藏，请授权 GitHub 后重试。');
    const bytes = await response.arrayBuffer();
    // Keep the Git blob ID of these exact bytes for the normal save conflict check.
    const blob = new Blob(['blob ' + bytes.byteLength + '\0', bytes]);
    const digest = await crypto.subtle.digest('SHA-1', await blob.arrayBuffer());
    const sha = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    return { source: JSON.parse(new TextDecoder().decode(bytes)), sha };
  }
}
