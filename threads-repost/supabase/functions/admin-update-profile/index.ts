import { createClient } from 'jsr:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') || '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Max-Age': '86400'
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' }
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  try {
    /* 1. 校验调用者超管 (与 admin-create-user 同路径) */
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: '未登录' }, 401);

    const caller = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } }
    });
    const { data: { user }, error: userErr } = await caller.auth.getUser(token);
    if (userErr || !user) return json({ error: '登录态无效' }, 401);
    const { data: rpcRows } = await caller.rpc('get_my_profile');
    const profile = rpcRows && rpcRows[0] ? rpcRows[0] : null;
    if (!profile || profile.role !== 'superadmin' || profile.account_status !== 'active') {
      return json({ error: '需要超级管理员权限' }, 403);
    }

    /* 2. 参数 */
    const body = await req.json().catch(() => ({}));
    const targetId = String(body.user_id || '');
    if (!targetId) return json({ error: '缺少用户 ID' }, 400);
    const displayName = body.display_name !== undefined
      ? String(body.display_name).trim().slice(0, 40)
      : undefined;
    const avatarBase64 = typeof body.avatar_base64 === 'string' ? body.avatar_base64 : '';
    const avatarUrl = typeof body.avatar_url === 'string' ? String(body.avatar_url).trim().slice(0, 500) : '';

    const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false }
    });

    /* 3. 目标用户存在性 */
    const { data: target } = await admin.from('profiles').select('id').eq('id', targetId).maybeSingle();
    if (!target) return json({ error: '用户不存在' }, 404);

    const update: Record<string, unknown> = {};
    if (displayName !== undefined) update.display_name = displayName || null;

    if (avatarBase64) return json({ error: '新头像请通过服务器媒体库处理。' }, 400);
    if (avatarUrl) {
      update.avatar_url = avatarUrl;
    }

    if (Object.keys(update).length === 0) {
      return json({ error: '没有可更新的字段' }, 400);
    }

    const { data: updated, error: updErr } = await admin
      .from('profiles')
      .update(update)
      .eq('id', targetId)
      .select('id, username, display_name, avatar_url, role, account_status')
      .maybeSingle();
    if (updErr) return json({ error: '更新失败: ' + updErr.message }, 500);

    return json({ profile: updated, message: '已更新' });
  } catch (e) {
    return json({ error: '服务异常: ' + String((e && e.message) || e) }, 500);
  }
});
