const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../static/js/supabase.js'), 'utf8');
const types = source.slice(source.indexOf('var publicMediaBucket'), source.indexOf('var blogSupabase ='));
const upload = source.slice(source.indexOf('  publicMediaType('), source.indexOf('  async uploadMedia('));

function fixture() {
  const state = { owner:'active-author', provider:'email', profile:[{id:'active-author',role:'author',account_status:'active'}], used:0, writes:[], reads:[], register:true };
  const window = {Auth:{session:async () => ({user:{id:state.owner,app_metadata:{provider:state.provider,providers:[state.provider]}}})}};
  const blogSupabase = {
    rpc: async (method, arg) => {
      state.reads.push(method);
      if (method === 'get_my_profile') return {data:state.profile};
      if (method === 'blog_public_media_usage') return {data:state.used};
      assert.equal(method, 'register_blog_public_media');
      return state.register ? {data:{storage_path:arg.p_path, file_name:arg.p_file_name}} : {error:new Error('not uploaded')};
    },
    storage:{from(bucket) {
      assert.equal(bucket,'blog-uploads');
      return {upload:async (path, bytes, opts) => { state.writes.push({path,bytes,opts}); return {error:state.uploadError}; }};
    }}
  };
  const context = vm.createContext({window,blogSupabase,File,crypto});
  const auth = source.slice(source.indexOf('var BlogAuth ='), source.indexOf('if (!window.supabase'));
  vm.runInContext(auth, context);
  const admin = vm.runInContext(types+'({' + upload + '})', context);
  const compressed = new File(['x'], 'small.webp', {type:'image/webp'});
  admin.compressImage = async file => file.type === 'image/png' ? {original:compressed} : file;
  return {admin,state};
}

test('normalizes iOS files with no MIME, preserves HEIC bytes, and compresses eligible SDR images', async () => {
  const {admin,state} = fixture();
  const heic = new File(['original source'], 'IMG 0001.HEIC');
  await admin.uploadPublicMedia(heic, {operationId:'same',expectedUserId:'active-author'});
  const first = state.writes[0];
  assert.match(first.path,/\/same\.heic$/);
  assert.equal(Buffer.from(first.bytes).toString(),'original source');
  assert.equal(first.opts.contentType,'image/heic');
  await admin.uploadPublicMedia(new File(['ordinary original'], 'normal.png', {type:'image/png'}), {operationId:'normal'});
  assert.equal(state.writes[1].opts.contentType,'image/webp');
  assert.equal(state.writes[1].bytes.byteLength,1);
  assert.ok(state.writes.every(item => !item.opts.upsert));
});

test('refuses invalid formats, unrelated users, changed accounts and the quota threshold', async () => {
  const {admin,state} = fixture();
  const file = new File(['photo'], 'photo.jpg', {type:'image/jpeg'});
  await assert.rejects(admin.uploadPublicMedia(new File(['x'], 'payload.svg', {type:'image/svg+xml'})), /请选择/);
  await assert.rejects(admin.uploadPublicMedia(file, {expectedUserId:'different'}), /原账号/);
  state.profile[0].role = 'user';
  await assert.rejects(admin.uploadPublicMedia(file), /GitHub/);
  state.profile[0].role = 'author'; state.used = 750000000; state.register = false;
  await assert.rejects(admin.uploadPublicMedia(file), /达到站点储存预算/);
  assert.equal(state.writes.length,0);
});

test('allows an active GitHub user to upload an owned public moment attachment', async () => {
  const {admin,state} = fixture();
  state.profile[0].role = 'user';
  state.provider = 'github';
  const file = new File(['photo'], 'photo.jpg', {type:'image/jpeg'});
  const result = await admin.uploadPublicMedia(file, {operationId:'github-media'});
  assert.match(result.storage_path, /^active-author\/github-media\.jpg$/);
  assert.equal(state.writes.length,1);
});

test('registers an already uploaded object on retry without overwriting it', async () => {
  const {admin,state} = fixture();
  const file = new File(['photo'], 'photo.jpg', {type:'image/jpeg'});
  state.uploadError = {statusCode:'409'};
  const result = await admin.uploadPublicMedia(file, {operationId:'retry'});
  assert.match(result.storage_path,/\/retry\.jpg$/);
  assert.equal(state.writes[0].opts.upsert,false);
  assert.equal(state.reads.at(-1),'register_blog_public_media');
});

test('keeps an unreadable attachment out of the upload request', async () => {
  const {admin,state} = fixture();
  const file = new File(['photo'], 'photo.jpg', {type:'image/jpeg'});
  file.arrayBuffer = async () => { throw new Error('NotReadableError'); };
  await assert.rejects(admin.uploadPublicMedia(file, {operationId:'unreadable'}), {status:422});
  assert.equal(state.writes.length,0);
});
