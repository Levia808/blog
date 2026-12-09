-- ============================================================
-- supabase-moments.sql · 「动态」栏目 (朋友圈风格)
-- 表: moments (动态) / moment_likes (点赞) / moment_comments (评论)
-- 权限: 动态公开浏览 · 活跃 GitHub 用户及 staff 发布 · 注册用户点赞/评论
-- 幂等可重复执行
-- ============================================================

-- ① 动态表
CREATE TABLE IF NOT EXISTS public.moments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL DEFAULT '',
  media JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ② 点赞表 (同一用户对同一动态只能赞一次)
CREATE TABLE IF NOT EXISTS public.moment_likes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  moment_id UUID NOT NULL REFERENCES public.moments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (moment_id, user_id)
);

-- ③ 动态评论表 (支持回复)
CREATE TABLE IF NOT EXISTS public.moment_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  moment_id UUID NOT NULL REFERENCES public.moments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  parent_id UUID REFERENCES public.moment_comments(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.moment_comments ADD COLUMN IF NOT EXISTS parent_id UUID REFERENCES public.moment_comments(id) ON DELETE CASCADE;

-- ③b 评论点赞表
CREATE TABLE IF NOT EXISTS public.moment_comment_likes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id UUID NOT NULL REFERENCES public.moment_comments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (comment_id, user_id)
);

-- ④ RLS
ALTER TABLE public.moments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moment_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moment_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS moments_select ON public.moments;
DROP POLICY IF EXISTS moments_insert ON public.moments;
DROP POLICY IF EXISTS moments_update ON public.moments;
DROP POLICY IF EXISTS moments_delete ON public.moments;
DROP POLICY IF EXISTS likes_select ON public.moment_likes;
DROP POLICY IF EXISTS likes_insert ON public.moment_likes;
DROP POLICY IF EXISTS likes_update ON public.moment_likes;
DROP POLICY IF EXISTS likes_delete ON public.moment_likes;
DROP POLICY IF EXISTS moment_comments_select ON public.moment_comments;
DROP POLICY IF EXISTS moment_comments_insert ON public.moment_comments;
DROP POLICY IF EXISTS moment_comments_delete ON public.moment_comments;

-- 动态: 公开浏览, GitHub 用户发布本人动态, staff 保留发布能力, 本人或管理员编辑/删除
CREATE POLICY moments_select ON public.moments FOR SELECT USING (true);
CREATE POLICY moments_insert ON public.moments FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND (public.is_staff() OR public.is_active_github_user()));
CREATE POLICY moments_update ON public.moments
  FOR UPDATE USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());
CREATE POLICY moments_delete ON public.moments FOR DELETE USING (auth.uid() = user_id OR public.is_admin());

-- 点赞: 公开浏览, 登录用户只能赞/取消自己的 (含 UPDATE 供 upsert 幂等)
CREATE POLICY likes_select ON public.moment_likes FOR SELECT USING (true);
CREATE POLICY likes_insert ON public.moment_likes FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY likes_update ON public.moment_likes FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY likes_delete ON public.moment_likes FOR DELETE USING (auth.uid() = user_id);

-- 评论: 公开浏览, 登录用户写自己的, 发送者或管理员可删
CREATE POLICY moment_comments_select ON public.moment_comments FOR SELECT USING (true);
CREATE POLICY moment_comments_insert ON public.moment_comments FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY moment_comments_delete ON public.moment_comments FOR DELETE USING (auth.uid() = user_id OR public.is_admin());

-- 评论点赞: 公开浏览, 登录用户赞/取消自己的 (含 UPDATE 供 upsert)
ALTER TABLE public.moment_comment_likes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mcl_select ON public.moment_comment_likes;
DROP POLICY IF EXISTS mcl_insert ON public.moment_comment_likes;
DROP POLICY IF EXISTS mcl_update ON public.moment_comment_likes;
DROP POLICY IF EXISTS mcl_delete ON public.moment_comment_likes;
CREATE POLICY mcl_select ON public.moment_comment_likes FOR SELECT USING (true);
CREATE POLICY mcl_insert ON public.moment_comment_likes FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY mcl_update ON public.moment_comment_likes FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY mcl_delete ON public.moment_comment_likes FOR DELETE USING (auth.uid() = user_id);

-- ⑤ 权限
GRANT SELECT ON public.moments TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.moments TO authenticated;
GRANT SELECT ON public.moment_likes TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.moment_likes TO authenticated;
GRANT SELECT ON public.moment_comments TO anon, authenticated;
GRANT INSERT, DELETE ON public.moment_comments TO authenticated;
GRANT SELECT ON public.moment_comment_likes TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.moment_comment_likes TO authenticated;

-- ⑥ 更新时间触发器
DROP TRIGGER IF EXISTS moments_set_updated_at ON public.moments;
CREATE TRIGGER moments_set_updated_at
  BEFORE UPDATE ON public.moments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();
