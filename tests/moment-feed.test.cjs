const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const source = readFileSync(join(__dirname, '../static/js/moments.js'), 'utf8');
function query(responses) {
  const calls = [];
  const builder = {
    from: () => builder,
    select: (value) => { calls.push(value); return builder; },
    order: () => builder,
    range: () => Promise.resolve(responses.shift()),
  };
  const ctx = vm.createContext({window: {blogSupabase: builder}});
  vm.runInContext(source.slice(source.indexOf('  var commentQueries ='), source.indexOf('  function setFeedStatus')), ctx);
  return {fetch: () => ctx.queryMomentsPage(0, 49), calls};
}

test('a quota restriction is returned immediately, even when the error payload has no status', async () => {
  const feed = query([{status: 402, error: {message: 'exceed_storage_size_quota'}}]);
  await assert.rejects(feed.fetch, {status:402, message:'exceed_storage_size_quota'});
  assert.equal(feed.calls.length, 1);
});

test('relationship fallbacks still work and a valid empty feed stays empty', async () => {
  const feed = query([{status: 400, error: {code: 'PGRST200'}}, {status:200, data:[]}]);
  assert.deepEqual(await feed.fetch(), []);
  assert.match(feed.calls[0], /moment_comment_likes/);
  assert.doesNotMatch(feed.calls[1], /moment_comment_likes/);
});
