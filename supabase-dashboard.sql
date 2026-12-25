-- Apply after supabase-setup, supabase-moments and supabase-moments-visibility.
-- Content stays in its existing table. Only staff can see the reason for a decision.
begin;
create table if not exists public.moment_reports (
  id bigint generated always as identity primary key,
  moment_id uuid not null references public.moments(id) on delete cascade,
  reply_id uuid references public.moment_comments(id) on delete cascade,
  reporter_id uuid references public.profiles(id) on delete set null,
  reason text not null check (length(btrim(reason)) between 1 and 500),
  created_at timestamptz not null default now(),
  outcome text check (outcome in ('keep','hide')),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null
);
create unique index if not exists moment_reports_open on public.moment_reports
  (reporter_id,moment_id,reply_id) nulls not distinct where outcome is null;
alter table public.moment_reports enable row level security;
revoke all on public.moment_reports from public, anon, authenticated;
grant select on public.moment_reports to authenticated;
drop policy if exists staff_reports on public.moment_reports;
create policy staff_reports on public.moment_reports for select to authenticated using (public.is_superadmin());

create table if not exists public.moment_hidden (
  kind text not null check (kind in ('moment','reply')),
  target_id uuid not null,
  moment_id uuid not null references public.moments(id) on delete cascade,
  primary key(kind,target_id)
);
alter table public.moment_hidden enable row level security;
revoke all on public.moment_hidden from public, anon, authenticated;
grant select on public.moment_hidden to authenticated;
drop policy if exists staff_hidden on public.moment_hidden;
create policy staff_hidden on public.moment_hidden for select to authenticated using (public.is_superadmin());

create or replace function public.studio_visible(p_kind text,p_target uuid) returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
  select public.is_superadmin() or not exists(
    select 1 from public.moment_hidden where kind=p_kind and target_id=p_target
  )
$$;
revoke all on function public.studio_visible(text,uuid) from public;
grant execute on function public.studio_visible(text,uuid) to anon,authenticated;
drop policy if exists studio_moments on public.moments;
create policy studio_moments on public.moments as restrictive for select
  using (public.studio_visible('moment',id));
drop policy if exists studio_replies on public.moment_comments;
create policy studio_replies on public.moment_comments as restrictive for select
  using (public.studio_visible('reply',id) and exists(select 1 from public.moments m where m.id=moment_id));

create or replace function public.report_moment(p_moment uuid,p_reply uuid,p_reason text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare viewer uuid:=auth.uid();
begin
  if not exists(select 1 from public.profiles where id=viewer and account_status='active') or
     not exists(select 1 from public.moments where id=p_moment and public.studio_visible('moment',id)
        and (visibility='public' or (visibility='whitelist' and visible_to @> to_jsonb(viewer::text))
          or (visibility='blacklist' and not hidden_from @> to_jsonb(viewer::text)))) or
     (p_reply is not null and not exists(select 1 from public.moment_comments where
       id=p_reply and moment_id=p_moment and public.studio_visible('reply',id)))
  then raise exception '无法举报此内容'; end if;
  insert into public.moment_reports(moment_id,reply_id,reporter_id,reason)
    values(p_moment,p_reply,viewer,btrim(p_reason)) on conflict do nothing;
end $$;

create or replace function public.moderate_moment(p_moment uuid,p_reply uuid,p_action text,p_reason text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare object_kind text:=case when p_reply is null then 'moment' else 'reply' end;
        object_id uuid:=coalesce(p_reply,p_moment);
begin
  if public.is_superadmin() is not true then raise exception '需要管理员权限'; end if;
  if p_action is null or p_action not in ('keep','hide','restore') or
     length(btrim(coalesce(p_reason,''))) not between 1 and 500 then raise exception '请核对处理决定和原因'; end if;
  perform 1 from public.moments where id=p_moment for update;
  if not found or (p_reply is not null and not exists(
    select 1 from public.moment_comments where id=p_reply and moment_id=p_moment
  )) then raise exception '内容已变化'; end if;
  if p_action='hide' then
    insert into public.moment_hidden values(object_kind,object_id,p_moment);
  elsif p_action='restore' then
    delete from public.moment_hidden where kind=object_kind and target_id=object_id;
    if not found then raise exception '请刷新后再试'; end if;
  end if;
  if p_action<>'restore' then
    update public.moment_reports set outcome=p_action,resolved_by=auth.uid(),resolved_at=now()
      where moment_id=p_moment and reply_id is not distinct from p_reply and outcome is null;
    if not found and p_action='keep' then raise exception '举报已处理'; end if;
  end if;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
    values(auth.uid(),p_action,object_kind,object_id::text,jsonb_build_object('reason',p_reason));
end $$;
revoke all on function public.report_moment(uuid,uuid,text),public.moderate_moment(uuid,uuid,text,text) from public,anon;
grant execute on function public.report_moment(uuid,uuid,text),public.moderate_moment(uuid,uuid,text,text) to authenticated;
commit;
