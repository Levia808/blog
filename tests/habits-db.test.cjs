// Run with @electric-sql/pglite on NODE_PATH. No Supabase credentials.
const { PGlite } = require('@electric-sql/pglite');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const owner = '00000000-0000-0000-0000-000000000001';
const other = '00000000-0000-0000-0000-000000000002';
async function fixture() {
  const db = new PGlite();
  const sql = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const setup = sql('supabase-setup.sql');
  await db.exec(`
    create role authenticated;
    create role anon;
    create schema auth;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);
    create table storage.objects(bucket_id text, name text primary key);
    alter table storage.objects enable row level security;
    grant usage on schema auth,storage to authenticated,anon;
    grant select,insert,delete on storage.objects to authenticated,anon;
    create table public.moments(id uuid default gen_random_uuid(),user_id uuid,content text,created_at timestamptz,
      media jsonb default '[]',visibility text default 'public');
    create table auth.users(id uuid primary key);
    create table auth.identities(user_id uuid, provider text, identity_data jsonb);
    create table public.profiles(id uuid, account_status text, role text);
    create function auth.uid() returns uuid language sql as $$
      select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
    $$;
    insert into auth.users values ('${owner}'), ('${other}');
    insert into auth.identities values
      ('${owner}','github','{"user_name":"Levia808"}'), ('${other}','github','{"login":"another"}');
    insert into public.profiles select id,'active','superadmin' from auth.users;
    ${setup.match(/CREATE OR REPLACE FUNCTION public\.has_any_role\([\s\S]*?\$\$;/)[0]}
    ${setup.match(/CREATE OR REPLACE FUNCTION public\.is_superadmin\([\s\S]*?\$\$;/)[0]}
  `);
  await db.exec(sql('supabase-habits.sql'));
  async function query(uid, text, values) {
    return db.transaction(async tx => {
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [uid || '']);
      await tx.exec(uid ? 'set local role authenticated' : 'set local role anon');
      return (await tx.query(text,values)).rows;
    });
  }
  async function call(uid,name,args={}) {
    const params = {
      is_habit_owner:[],
      habit_journal:[args.p_revision??null,args.p_habits && JSON.stringify(args.p_habits)],
      habit_day:[args.p_from,args.p_to],
      habit_add_note:[args.p_id,args.p_time,args.p_text,args.p_photos],
      habit_remove_note:[args.p_id],
    };
    if (!Object.hasOwn(params,name)) throw Error('Unknown RPC');
    const values = params[name];
    return (await query(uid,'select public.'+name+'('+values.map((_,i)=>'$'+(i+1)).join(',')+') as entry', values))[0].entry;
  }
  const rpc = (uid,p_revision,p_habits)=>call(uid,'habit_journal',{p_revision,p_habits});
  return {db,rpc,call,query};
}
module.exports = {fixture,owner,other};
if (require.main === module) require('node:test')('habit journal enforces owner, account status and revisions',async () => {
  const {db,rpc} = await fixture();
  try {
    const denied = {code:'42501'};
    await assert.rejects(rpc(null),denied);
    assert.deepEqual(await rpc(owner),{revision:0,habits:[]});
    const habits = [{name:'Private row'}];
    assert.deepEqual(await rpc(owner,0,habits),{revision:1,habits});
    await assert.rejects(rpc(other),denied);
    await assert.rejects(rpc(other,0,habits),denied);
    await assert.rejects(db.transaction(tx => tx.exec('set local role authenticated; select * from habit_journals')),denied);
    await assert.rejects(rpc(owner,0,[]),{code:'40001'});
    assert.deepEqual(await rpc(owner),{revision:1,habits});
    assert.equal((await rpc(owner,1,[])).revision,2);
    await assert.rejects(rpc(owner,1,habits),{code:'40001'});
    await db.exec("update profiles set account_status='suspended'");
    await assert.rejects(rpc(owner),denied);
  } finally { await db.close(); }
});

if (require.main === module) require('node:test')('timeline scopes both sources and private photo permissions', async () => {
  const {db,call,query}=await fixture();
  try {
    const denied={code:'42501'};
    const day={p_from:'2026-12-29T00:00:00+08:00',p_to:'2026-12-30T00:00:00+08:00'};
    await db.exec(`insert into public.moments(user_id,content,created_at) values
      ('${owner}','start','${day.p_from}'), ('${owner}','end','${day.p_to}'),
      ('${other}','other','${day.p_from}'), ('${owner}','evening','2026-12-29 15:59:59Z')`);
    const picture=owner+'/image.webp';
    const note={p_id:owner,p_time:'2026-12-29T11:00:00+08:00',p_text:'Private',p_photos:[picture]};
    await assert.rejects(call(owner,'habit_add_note',note),/Missing private photo/);
    const insert="insert into storage.objects values ('habit-photos',$1)";
    await assert.rejects(query(other,insert,[other+'/other.webp']),denied);
    await query(owner,insert,[picture]);
    assert.deepEqual(await query(other,'select * from storage.objects'),[]);
    assert.deepEqual(await query(null,'select * from storage.objects'),[]);
    await assert.rejects(call(other,'habit_add_note',note),denied);
    await call(owner,'habit_add_note',note);
    await call(owner,'habit_add_note',note);
    assert.deepEqual((await call(owner,'habit_day',day)).map(n=>n.content),['start','Private','evening']);
    assert.equal((await db.query('select * from moments')).rows.length,4);
    await assert.rejects(call(other,'habit_day',day),denied);
    await assert.rejects(call(null,'habit_day',day),denied);
    await assert.rejects(call(other,'habit_remove_note',note),denied);
    assert.deepEqual(await call(owner,'habit_remove_note',note),[picture]);
  } finally {await db.close();}
});
