-- Apply after supabase-setup.sql, supabase-moments.sql and supabase-moments-visibility.sql.
begin;
create table if not exists public.habit_journals (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 1,
  habits jsonb not null check (jsonb_typeof(habits) = 'array')
);
alter table public.habit_journals enable row level security;
revoke all on public.habit_journals from public, anon, authenticated;

create or replace function public.is_habit_owner() returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_superadmin() is true and exists (
    select 1 from auth.identities i where i.user_id = auth.uid() and i.provider = 'github'
      and lower(coalesce(i.identity_data->>'user_name', i.identity_data->>'login',
                         i.identity_data->>'preferred_username')) = 'levia808'
  );
$$;
revoke all on function public.is_habit_owner() from public, anon;
grant execute on function public.is_habit_owner() to authenticated;

create or replace function public.habit_journal(
  p_revision bigint default null, p_habits jsonb default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  entry public.habit_journals;
begin
  if not public.is_habit_owner() then
    raise exception 'Private journal' using errcode = '42501';
  end if;

  if p_revision is null and p_habits is null then
    select * into entry from public.habit_journals where owner_id = uid;
  else
    if p_revision = 0 then
      insert into public.habit_journals(owner_id, habits) values (uid, p_habits)
        on conflict do nothing returning * into entry;
    else
      update public.habit_journals set revision = revision + 1, habits = p_habits
        where owner_id = uid and revision = p_revision returning * into entry;
    end if;
    if not found then
      raise exception 'Reload journal before saving' using errcode = '40001';
    end if;
  end if;
  return jsonb_build_object('revision', coalesce(entry.revision, 0),
                            'habits', coalesce(entry.habits, '[]'::jsonb));
end;
$$;
revoke all on function public.habit_journal(bigint,jsonb) from public, anon;
grant execute on function public.habit_journal(bigint,jsonb) to authenticated;

-- Private photos never enter the public media registry, feed or upload queue.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('habit-photos','habit-photos',false,26214400,
        array['image/jpeg','image/png','image/webp','image/gif','image/avif','image/heic','image/heif'])
on conflict (id) do nothing;
do $$ begin
  if exists(select 1 from storage.buckets where id='habit-photos' and public is not false) then
    raise exception 'habit-photos must be a private bucket';
  end if;
end $$;

drop policy if exists habit_photos_read on storage.objects;
create policy habit_photos_read on storage.objects for select to authenticated
  using (bucket_id='habit-photos' and split_part(name,'/',1)=auth.uid()::text and public.is_habit_owner());
drop policy if exists habit_photos_write on storage.objects;
create policy habit_photos_write on storage.objects for insert to authenticated
  with check (bucket_id='habit-photos' and split_part(name,'/',1)=auth.uid()::text and public.is_habit_owner());
drop policy if exists habit_photos_delete on storage.objects;
create policy habit_photos_delete on storage.objects for delete to authenticated
  using (bucket_id='habit-photos' and split_part(name,'/',1)=auth.uid()::text and public.is_habit_owner());

create table if not exists public.habit_notes (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  logged_at timestamptz not null,
  content text not null check (length(content)<=2000),
  photos text[] not null check (cardinality(photos)<=9),
  check (length(trim(content))>0 or cardinality(photos)>0)
);
create index if not exists habit_notes_by_time on public.habit_notes(owner_id,logged_at);
alter table public.habit_notes enable row level security;
revoke all on public.habit_notes from public, anon, authenticated;

create or replace function public.habit_add_note(p_id uuid,p_time timestamptz,p_text text,p_photos text[])
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_habit_owner() then raise exception 'Private journal' using errcode='42501'; end if;
  if exists (
    select 1 from unnest(p_photos) path where not exists (
      select 1 from storage.objects o where o.bucket_id='habit-photos' and o.name=path
        and split_part(o.name,'/',1)=auth.uid()::text
    )
  ) then raise exception 'Missing private photo'; end if;
  insert into public.habit_notes values(p_id,auth.uid(),p_time,p_text,p_photos) on conflict (id) do nothing;
  if not exists(select 1 from public.habit_notes where id=p_id and owner_id=auth.uid()
    and logged_at=p_time and content=p_text and photos=p_photos) then raise exception 'Note conflict'; end if;
  return p_id;
end $$;

create or replace function public.habit_day(p_from timestamptz,p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_habit_owner() then raise exception 'Private journal' using errcode='42501'; end if;
  if p_to<=p_from or p_to-p_from>interval '26 hours' then raise exception 'Invalid day'; end if;
  return (select coalesce(jsonb_agg(items order by items.created_at,items.id),'[]'::jsonb) from (
    select id, logged_at as created_at, content, to_jsonb(photos) as media, 'note' as source, 'private' as visibility
      from public.habit_notes where owner_id=auth.uid() and logged_at>=p_from and logged_at<p_to
    union all
    select id, created_at, content, media, 'moment', visibility
      from public.moments where user_id=auth.uid() and created_at>=p_from and created_at<p_to
  ) items);
end $$;

create or replace function public.habit_remove_note(p_id uuid) returns text[]
language plpgsql security definer set search_path = '' as $$
declare paths text[];
begin
  if not public.is_habit_owner() then raise exception 'Private journal' using errcode='42501'; end if;
  delete from public.habit_notes where owner_id=auth.uid() and id=p_id returning photos into paths;
  return paths;
end $$;
revoke all on function public.habit_day(timestamptz,timestamptz),public.habit_add_note(uuid,timestamptz,text,text[]),public.habit_remove_note(uuid) from public,anon;
grant execute on function public.habit_day(timestamptz,timestamptz),public.habit_add_note(uuid,timestamptz,text,text[]),public.habit_remove_note(uuid) to authenticated;
commit;
