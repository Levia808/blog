BEGIN;

-- A GitHub-linked active account may publish its own moments and their public attachments.
CREATE OR REPLACE FUNCTION public.is_active_github_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    JOIN auth.identities AS github_identity ON github_identity.user_id = profile.id
    WHERE profile.id = (SELECT auth.uid())
      AND profile.account_status = 'active'
      AND github_identity.provider = 'github'
  );
$function$;
REVOKE ALL ON FUNCTION public.is_active_github_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_github_user() TO authenticated;

DROP POLICY IF EXISTS moments_insert ON public.moments;
CREATE POLICY moments_insert ON public.moments FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND (public.is_staff() OR public.is_active_github_user())
  );

CREATE OR REPLACE FUNCTION public.blog_public_media_usage() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT CASE WHEN public.is_staff() OR public.is_active_github_user() THEN (
    SELECT coalesce(sum((metadata->>'size')::bigint), 0)::bigint FROM storage.objects
  ) END;
$function$;
REVOKE ALL ON FUNCTION public.blog_public_media_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.blog_public_media_usage() TO authenticated;

DROP POLICY IF EXISTS blog_uploads_insert ON storage.objects;
CREATE POLICY blog_uploads_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'blog-uploads'
    AND (public.is_staff() OR public.is_active_github_user())
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND name ~ '^[a-f0-9-]{36}/[A-Za-z0-9_-]{1,100}\.(jpg|png|webp|gif|avif|heic|heif|mp4|webm|mov)$'
    AND public.blog_public_media_usage() < 750000000
  );

CREATE OR REPLACE FUNCTION public.register_blog_public_media(p_path text, p_file_name text)
RETURNS public.media_assets
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  item storage.objects;
  asset public.media_assets;
BEGIN
  IF NOT (public.is_staff() OR public.is_active_github_user())
      OR pg_catalog.split_part(p_path, '/', 1) IS DISTINCT FROM auth.uid()::text
      OR p_path !~ '^[a-f0-9-]{36}/[A-Za-z0-9_-]{1,100}\.(jpg|png|webp|gif|avif|heic|heif|mp4|webm|mov)$' THEN
    RAISE EXCEPTION 'Media upload access required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO STRICT item FROM storage.objects WHERE bucket_id = 'blog-uploads' AND name = p_path;
  INSERT INTO public.media_assets (storage_bucket, storage_path, file_name, mime_type, size_bytes, public_url, uploaded_by)
    VALUES ('blog-uploads', p_path, left(coalesce(nullif(p_file_name, ''), '媒体'), 200),
      item.metadata->>'mimetype', (item.metadata->>'size')::bigint,
      'https://pbmmnnlxjzttukhfgcfu.supabase.co/storage/v1/object/public/blog-uploads/' || p_path, auth.uid())
    ON CONFLICT (storage_path) DO UPDATE SET deleted_at = NULL
    WHERE public.media_assets.storage_bucket = 'blog-uploads' AND public.media_assets.uploaded_by = auth.uid()
    RETURNING * INTO STRICT asset;
  RETURN asset;
END;
$function$;
REVOKE ALL ON FUNCTION public.register_blog_public_media(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_blog_public_media(text,text) TO authenticated;

COMMIT;
