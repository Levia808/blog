const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const source = readFileSync(join(__dirname, '../static/js/supabase.js'), 'utf8');
const start = source.indexOf('var BlogAuth =');
const end = source.indexOf("if (!window.supabase", start);
const context = vm.createContext({ window: {} });
vm.runInContext(source.slice(start, end), context);
const canPublish = context.window.BlogAuth.canPublishMoments;

test('active GitHub-linked users can publish their own moments', () => {
  const user = { id: 'u1', app_metadata: { provider: 'github', providers: ['github'] } };
  assert.equal(canPublish(user, { id: 'u1', account_status: 'active', role: 'user' }), true);
  assert.equal(canPublish(
    { id: 'u1', app_metadata: { provider: 'email', providers: ['email', 'github'] } },
    { id: 'u1', account_status: 'active', role: 'user' }
  ), true);
});

test('publication rejects non-GitHub, inactive, and mismatched profiles while tolerating an unavailable profile RPC', () => {
  const profile = { id: 'u1', account_status: 'active', role: 'user' };
  assert.equal(canPublish({ id: 'u1', app_metadata: { provider: 'email', providers: ['email'] } }, profile), false);
  assert.equal(canPublish({ id: 'u1', app_metadata: { provider: 'github' } }, { ...profile, account_status: 'suspended' }), false);
  assert.equal(canPublish({ id: 'u1', app_metadata: { provider: 'github' } }, { ...profile, id: 'u2' }), false);
  assert.equal(canPublish({ id: 'u1', app_metadata: { provider: 'github' } }, null), true);
});

test('existing active authors retain the publisher entry', () => {
  assert.equal(canPublish(
    { id: 'author', app_metadata: { provider: 'email' } },
    { id: 'author', account_status: 'active', role: 'author' }
  ), true);
});
