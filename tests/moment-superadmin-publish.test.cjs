const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const supabaseSource = readFileSync(join(__dirname, '../static/js/supabase.js'), 'utf8');
const momentsSource = readFileSync(join(__dirname, '../static/js/moments.js'), 'utf8');

function fixture() {
  let session = null;
  let rpcImpl = async () => ({ data: [] });
  let getUserCalls = 0;
  const client = {
    auth: {
      getUser: async () => { getUserCalls++; throw new Error('network unavailable'); },
      getSession: async () => ({ data: { session } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
    },
    rpc: (...args) => rpcImpl(...args)
  };
  const window = {
    localStorage: {},
    blogSupabase: client,
    supabase: { createClient: () => client },
    PwaSync: null
  };
  const context = vm.createContext({
    window,
    document: {},
    console,
    feedRetry: { disabled: false },
    loginWall: { hidden: false },
    composer: { hidden: true },
    currentUser: null,
    currentProfile: null,
    loadedMoments: [],
    momentsLoadGeneration: 0,
    feedRestricted: false,
    renderMomentSnapshot() {},
    showComposer(show) { context.composer.hidden = !show; },
    loadMoments: async () => {},
    setTimeout,
    clearTimeout
  });
  vm.runInContext(supabaseSource, context);
  delete window.Profile.getOwn;
  context.fabEl = {
    classList: {
      toggle(name, visible) { context.fabVisible = visible; },
      remove() { context.fabVisible = false; }
    }
  };
  context.authSyncGeneration = 0;
  const start = momentsSource.indexOf('  async function syncAuth() {');
  const end = momentsSource.indexOf('  mcPublishBtn.addEventListener', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const authFunction = momentsSource.slice(start, end).trim().replace(/\n\s*$/, '');
  vm.runInContext('window.__syncAuthForTest = ' + authFunction, context);
  return {
    context, client,
    set session(value) { session = value; },
    set rpc(value) { rpcImpl = value; },
    get getUserCalls() { return getUserCalls; }
  };
}

test('active superadmin sees the publisher when the cached Supabase bundle lacks getOwn', async () => {
  const f = fixture();
  const user = { id: 'admin-id', app_metadata: { provider: 'github' } };
  f.session = { user };
  f.rpc = async (name) => {
    assert.equal(name, 'get_my_profile');
    return { data: [{ id: user.id, role: 'superadmin', account_status: 'active' }] };
  };

  await f.context.window.__syncAuthForTest();

  assert.equal(f.getUserCalls, 0);
  assert.equal(f.context.fabVisible, true);
  assert.equal(f.context.currentProfile.role, 'superadmin');
});

test('authors and active GitHub users retain publishing; regular email and suspended users do not', async () => {
  for (const [role, account_status, provider, expected] of [
    ['author', 'active', 'email', true],
    ['user', 'active', 'github', true],
    ['user', 'active', 'email', false],
    ['superadmin', 'suspended', 'github', false]
  ]) {
    const f = fixture();
    const user = { id: role + provider, app_metadata: { provider } };
    f.session = { user };
    f.rpc = async () => ({ data: [{ id: user.id, role, account_status }] });
    await f.context.window.__syncAuthForTest();
    assert.equal(f.context.fabVisible, expected, role + '/' + provider + '/' + account_status);
  }
});

test('a late profile response from the previous account cannot replace the current account', async () => {
  const f = fixture();
  let resolveOld;
  const oldUser = { id: 'old', app_metadata: { provider: 'github' } };
  const newUser = { id: 'new', app_metadata: { provider: 'github' } };
  f.session = { user: oldUser };
  let requests = 0;
  f.rpc = async () => {
    requests++;
    if (requests === 1) return new Promise(resolve => { resolveOld = resolve; });
    return { data: [{ id: 'new', role: 'superadmin', account_status: 'active' }] };
  };

  const oldRequest = f.context.window.__syncAuthForTest();
  await new Promise(setImmediate);
  f.session = { user: newUser };
  await f.context.window.__syncAuthForTest();
  resolveOld({ data: [{ id: 'old', role: 'superadmin', account_status: 'active' }] });
  await oldRequest;

  assert.equal(f.context.currentUser.id, 'new');
  assert.equal(f.context.currentProfile.id, 'new');
  assert.equal(f.context.fabVisible, true);
});
