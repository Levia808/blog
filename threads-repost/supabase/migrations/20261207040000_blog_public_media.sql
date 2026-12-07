BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('blog-uploads', 'blog-uploads', true, 26214400, ARRAY[
  'image/jpeg','image/png','image/webp','image/gif','image/avif','image/heic','image/heif',
  'video/mp4','video/webm','video/quicktime'
]);

-- Check project-wide use before new uploads, leaving headroom for simultaneous requests.
CREATE FUNCTION public.blog_public_media_usage() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN public.is_staff() THEN (
    SELECT coalesce(sum((metadata->>'size')::bigint), 0)::bigint FROM storage.objects
  ) END;
$$;
REVOKE EXECUTE ON FUNCTION public.blog_public_media_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.blog_public_media_usage() TO authenticated;

CREATE POLICY blog_uploads_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'blog-uploads' AND public.is_staff()
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND name ~ '^[a-f0-9-]{36}/[A-Za-z0-9_-]{1,100}\.(jpg|png|webp|gif|avif|heic|heif|mp4|webm|mov)$'
    AND public.blog_public_media_usage() < 750000000);
CREATE POLICY blog_uploads_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'blog-uploads' AND (public.is_superadmin()
    OR (public.is_staff() AND (storage.foldername(name))[1] = (SELECT auth.uid())::text)));
CREATE POLICY blog_uploads_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'blog-uploads' AND (public.is_superadmin()
    OR (public.is_staff() AND (storage.foldername(name))[1] = (SELECT auth.uid())::text)));

CREATE FUNCTION public.register_blog_public_media(p_path text, p_file_name text) RETURNS public.media_assets
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  item storage.objects;
  asset public.media_assets;
BEGIN
  IF NOT public.is_staff() OR pg_catalog.split_part(p_path, '/', 1) IS DISTINCT FROM auth.uid()::text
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
$$;
REVOKE EXECUTE ON FUNCTION public.register_blog_public_media(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_blog_public_media(text,text) TO authenticated;

-- A public object URL remains public when its parent post changes visibility.
CREATE FUNCTION public.blog_guard_public_moment_media() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.visibility <> 'public' AND EXISTS (
    SELECT FROM jsonb_array_elements_text(NEW.media) AS entry(url)
     WHERE url LIKE 'https://pbmmnnlxjzttukhfgcfu.supabase.co/storage/v1/object/public/blog-uploads/%'
  ) THEN
    RAISE EXCEPTION '此动态附有公开文件。设为限制可见前，请移除附件，并在媒体库删除不再公开的文件。' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER blog_guard_public_moment_media
BEFORE INSERT OR UPDATE OF media, visibility ON public.moments
FOR EACH ROW EXECUTE FUNCTION public.blog_guard_public_moment_media();

COMMIT;
