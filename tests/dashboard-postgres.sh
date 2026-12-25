#!/bin/sh
# Isolated local PostgreSQL. No host files mounted or network connections.
set -eu
cd "$(dirname "$0")/.."
{
cat <<'SQL'
create role anon;
create role authenticated;
create schema auth;
grant usage on schema auth to authenticated,anon;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.viewer',true),'')::uuid$$;
create table public.profiles(id uuid primary key,account_status text);
create table public.audit_logs(actor_id uuid, action text, entity_type text,entity_id text,metadata jsonb);
create function public.is_superadmin() returns boolean language sql stable as $$select coalesce(auth.uid()='00000000-0000-0000-0000-000000000001',false)$$;
create function public.is_admin() returns boolean language sql stable as $$ select public.is_superadmin() $$;
create function public.is_staff() returns boolean language sql stable as $$ select false $$;
create function public.is_active_github_user() returns boolean language sql stable as $$ select false $$;
create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new; end$$;
SQL
cat supabase-moments.sql supabase-moments-visibility.sql supabase-dashboard.sql supabase-dashboard.sql
cat <<'SQL'
insert into profiles values ('00000000-0000-0000-0000-000000000001','active'),('00000000-0000-0000-0000-000000000002','active');
insert into moments (id,user_id,content) values ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','test');
insert into moment_comments (id,moment_id,user_id,content) values ('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','reply');
set role authenticated;
set test.viewer='00000000-0000-0000-0000-000000000002';
do $$begin
for i in 1..2 loop
perform report_moment('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004','test');
end loop;
assert (select count(*) from moment_reports)=0;
end$$;
set test.viewer='00000000-0000-0000-0000-000000000001';
do $$begin
assert (select count(*) from moment_reports)=1;
perform moderate_moment('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004','hide','test');
assert (select count(*) from moment_reports where outcome='hide')=1;
end$$;
set role anon;
set test.viewer='';
do $$begin assert (select count(*) from moment_comments)=0; end$$;
set role authenticated;
set test.viewer='00000000-0000-0000-0000-000000000001';
do $$begin
perform moderate_moment('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004','restore','test');
perform moderate_moment('00000000-0000-0000-0000-000000000003',null,'hide','test');
end$$;
set role anon;
set test.viewer='';
do $$begin assert (select count(*) from moments)=0; assert (select count(*) from moment_comments)=0; end$$;
set role authenticated;
set test.viewer='00000000-0000-0000-0000-000000000001';
do $$begin perform moderate_moment('00000000-0000-0000-0000-000000000003',null,'restore','test'); end$$;
set role anon;
set test.viewer='';
do $$begin assert (select count(*) from moments)=1; assert (select count(*) from moment_comments)=1; end$$;
reset role;
do $$begin assert (select count(*) from audit_logs)=4;end$$;
select 'OK: dashboard migration, reports, visibility, restore and audit';
SQL
} | docker run --rm --network none -i --user postgres --entrypoint sh supabase/postgres:17.6.1.166 -ec '
  initdb -D /tmp/database -A trust --no-locale -E UTF8 >/dev/null
  pg_ctl -D /tmp/database -o "-k /tmp -c listen_addresses=" -l /tmp/test-log -w start >/dev/null
  PGOPTIONS="-c client_min_messages=warning" psql -h /tmp -v ON_ERROR_STOP=1 -q postgres
'
