-- Run after supabase-setup.sql. Only published, public notes go in this table.
begin;
create table if not exists public.blog_sticky_notes (
  id uuid primary key default gen_random_uuid(),
  page_path text not null check (left(page_path,1) = '/' and length(page_path) <= 2048),
  message text not null,
  signature text not null default '' check (length(signature) <= 14),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  cat boolean not null default false,
  size integer not null check (size between 48 and 100),
  angle integer not null check (angle between -18 and 18),
  x_ratio double precision not null check (x_ratio between 0 and 1),
  y_px double precision not null check (y_px between 0 and 10000000),
  anchor_key text check (length(anchor_key) between 1 and 256),
  anchor_x double precision check (anchor_x between 0 and 1),
  anchor_y double precision check (anchor_y between 0 and 1),
  check ((anchor_key is null) = (anchor_x is null) and (anchor_key is null) = (anchor_y is null)),
  updated_at timestamptz not null default now()
);
-- Also upgrade existing notes. Persist a catalog ID, never a user-provided font URL.
alter table public.blog_sticky_notes add column if not exists font_id text
  not null default 'guanxu';
alter table public.blog_sticky_notes
  drop constraint if exists blog_sticky_notes_message_check,
  add constraint blog_sticky_notes_message_check check (
    length(btrim(replace(message, chr(10), ''))) > 0
    and length(replace(message, chr(10), '')) <= 200
    and length(message)-length(replace(message, chr(10), '')) <= 11),
  add column if not exists font_scale integer not null default 100 check (font_scale between 60 and 150),
  drop constraint if exists blog_sticky_notes_font_id_check,
  add constraint blog_sticky_notes_font_id_check check (font_id in ('guanxu','xihuan','bangbang','xiaoya','zhangqingping','woyiqingchen'));
create index if not exists blog_sticky_notes_path on public.blog_sticky_notes(page_path);
drop trigger if exists sticky_note_stamp on public.blog_sticky_notes;
create trigger sticky_note_stamp before update on public.blog_sticky_notes
  for each row execute function public.set_updated_at();
alter table public.blog_sticky_notes enable row level security;
revoke all on public.blog_sticky_notes from public, anon, authenticated;
grant select on public.blog_sticky_notes to anon, authenticated;
grant insert (page_path,message,signature,font_id,font_scale,color,cat,size,angle,x_ratio,y_px,anchor_key,anchor_x,anchor_y),
      update (message,signature,font_id,font_scale,color,cat,size,angle,x_ratio,y_px,anchor_key,anchor_x,anchor_y),
      delete on public.blog_sticky_notes to authenticated;
drop policy if exists sticky_note_read on public.blog_sticky_notes;
create policy sticky_note_read on public.blog_sticky_notes for select to anon,authenticated using (true);
drop policy if exists sticky_note_manage on public.blog_sticky_notes;
create policy sticky_note_manage on public.blog_sticky_notes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
commit;
