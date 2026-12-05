-- Apply after communication-book.sql. Channel credentials are encrypted in Supabase Vault.
begin;
create table if not exists public.pp_line_channels(
 school_id uuid primary key references public.pp_schools(id),
 bot_id text not null,bot_name text not null,add_url text not null,
 token_secret uuid not null,signature_secret uuid not null,
 enabled boolean not null default false,verified boolean not null default false,updated_at timestamptz not null default now()
);
create table if not exists public.pp_line_subscriptions(
 link_id uuid primary key references public.pp_family_links(id) on delete cascade,
 school_id uuid not null references public.pp_schools(id),line_user text not null,
 active boolean not null default true,connected_at timestamptz not null default now()
);
create table if not exists public.pp_line_link_codes(
 link_id uuid primary key references public.pp_family_links(id) on delete cascade,
 code_hash text unique not null,issued_at timestamptz not null default now(),expires_at timestamptz not null
);
create table if not exists public.pp_line_events(
 school_id uuid not null references public.pp_schools(id),event_id text not null,created_at timestamptz not null default now(),
 primary key(school_id,event_id)
);
create table if not exists public.pp_line_outbox(
 id uuid primary key default gen_random_uuid(),entry_id uuid not null references public.pp_communication_entries(id),
 link_id uuid not null references public.pp_family_links(id),school_id uuid not null references public.pp_schools(id),
 payload jsonb not null,status text not null default 'pending' check(status in ('pending','sending','accepted','failed','cancelled')),
 attempts integer not null default 0,created_at timestamptz not null default now(),next_attempt timestamptz not null default now(),
 lease_id uuid,accepted_at timestamptz,last_error text not null default '',unique(entry_id,link_id)
);
create index if not exists pp_line_dispatch_due on public.pp_line_outbox(next_attempt) where status in ('pending','sending');
create index if not exists pp_line_school_subscriptions on public.pp_line_subscriptions(school_id,line_user);
alter table public.pp_line_channels enable row level security;
alter table public.pp_line_subscriptions enable row level security;
alter table public.pp_line_link_codes enable row level security;
alter table public.pp_line_events enable row level security;
alter table public.pp_line_outbox enable row level security;
revoke all on public.pp_line_channels,public.pp_line_subscriptions,public.pp_line_link_codes,public.pp_line_events,public.pp_line_outbox from public,anon,authenticated;

create or replace function public.pp_line_version() returns integer language sql stable set search_path='' as $$select 1$$;
create or replace function public.pp_line_config(p_school uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c public.pp_line_channels;
begin
 if not public.pp_is_admin() then raise exception 'ADMIN_REQUIRED';end if;
 select * into c from public.pp_line_channels where school_id=p_school;
 return jsonb_build_object('configured',c.school_id is not null,'enabled',coalesce(c.enabled,false),'verified',coalesce(c.verified,false),'name',coalesce(c.bot_name,''),'add_url',coalesce(c.add_url,''),
 'parents',(select count(*) from public.pp_line_subscriptions s join public.pp_family_links f on f.id=s.link_id where s.school_id=p_school and s.active and f.active and f.kind='parent'),
 'pending',(select count(*) from public.pp_line_outbox where school_id=p_school and status in ('pending','sending')),
 'accepted',(select count(*) from public.pp_line_outbox where school_id=p_school and status='accepted'),
 'failed',(select count(*) from public.pp_line_outbox where school_id=p_school and status='failed'));
end;$$;
-- Only the authenticated parent owning the child link can request or remove a connection.
create or replace function public.pp_line_parent_status(p_link uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare f public.pp_family_links;c public.pp_line_channels;
begin
 if not public.pp_password_ready() then raise exception 'PASSWORD_CHANGE_REQUIRED';end if;
 select * into f from public.pp_family_links where id=p_link and user_id=auth.uid() and active and kind='parent';
 if not found then raise exception 'PARENT_LINK_REQUIRED';end if;
 select * into c from public.pp_line_channels where school_id=f.school_id;
 return jsonb_build_object('ready',coalesce(c.enabled and c.verified,false),'name',coalesce(c.bot_name,''),'add_url',coalesce(c.add_url,''),
 'connected',exists(select 1 from public.pp_line_subscriptions where link_id=p_link and active));
end;$$;
create or replace function public.pp_line_begin_link(p_link uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare f public.pp_family_links;code text;
begin
 if not public.pp_password_ready() then raise exception 'PASSWORD_CHANGE_REQUIRED';end if;
 select * into f from public.pp_family_links where id=p_link and user_id=auth.uid() and active and kind='parent' for update;
 if not found then raise exception 'PARENT_LINK_REQUIRED';end if;
 if not exists(select 1 from public.pp_line_channels where school_id=f.school_id and enabled and verified) then raise exception 'LINE_NOT_READY';end if;
 if exists(select 1 from public.pp_line_link_codes where link_id=p_link and issued_at>now()-interval '30 seconds') then raise exception 'PLEASE_WAIT_30_SECONDS';end if;
 code:='CG-'||upper(replace(gen_random_uuid()::text,'-',''));
 insert into public.pp_line_link_codes(link_id,code_hash,expires_at) values(p_link,encode(sha256(convert_to(code,'UTF8')),'hex'),now()+interval '15 minutes')
 on conflict(link_id) do update set code_hash=excluded.code_hash,issued_at=now(),expires_at=excluded.expires_at;
 return jsonb_build_object('code',code,'expires_at',now()+interval '15 minutes');
end;$$;
create or replace function public.pp_line_disconnect(p_link uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.pp_password_ready() or not exists(select 1 from public.pp_family_links where id=p_link and user_id=auth.uid() and active and kind='parent') then raise exception 'PARENT_LINK_REQUIRED';end if;
 delete from public.pp_line_subscriptions where link_id=p_link;
 delete from public.pp_line_link_codes where link_id=p_link;
 update public.pp_line_outbox set status='cancelled',last_error='PARENT_DISCONNECTED' where link_id=p_link and status in ('pending','sending');
end;$$;
create or replace function public.pp_line_set_enabled(p_school uuid,p_enabled boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.pp_is_admin() then raise exception 'ADMIN_REQUIRED';end if;
 update public.pp_line_channels set enabled=coalesce(p_enabled,false) where school_id=p_school;
 if not found then raise exception 'LINE_NOT_CONFIGURED';end if;
end;$$;
-- Service-only RPCs. Never grant these to browser sessions, even administrators.
create or replace function public.pp_line_store_channel(p_school uuid,p_bot text,p_name text,p_url text,p_token text,p_secret text) returns void language plpgsql security definer set search_path='' as $$
declare c public.pp_line_channels;t uuid;s uuid;
begin
 if not exists(select 1 from public.pp_schools where id=p_school) then raise exception 'SCHOOL_NOT_FOUND';end if;
 if p_bot !~ '^U[0-9a-f]{32}$' or length(p_name)>120 or p_url !~ '^https://line.me/R/ti/p/[^[:space:]]+$' or length(p_token) not between 20 and 2000 or p_secret !~ '^[a-fA-F0-9]{32}$' then raise exception 'INVALID_LINE_CHANNEL';end if;
 -- A channel cannot be shared between schools: LINE user identities are channel-scoped.
 if exists(select 1 from public.pp_line_channels where bot_id=p_bot and school_id<>p_school) then raise exception 'LINE_CHANNEL_ALREADY_ASSIGNED';end if;
 perform 1 from public.pp_schools where id=p_school for update;
 select * into c from public.pp_line_channels where school_id=p_school for update;
 if c.school_id is not null and c.bot_id<>p_bot then
  delete from public.pp_line_subscriptions where school_id=p_school;
  delete from public.pp_line_link_codes where link_id in (select id from public.pp_family_links where school_id=p_school);
  update public.pp_line_outbox set status='cancelled',last_error='CHANNEL_CHANGED' where school_id=p_school and status in ('pending','sending');
 end if;
 if c.school_id is null then
  t:=vault.create_secret(p_token,'pp_line_token_'||p_school::text);s:=vault.create_secret(p_secret,'pp_line_signature_'||p_school::text);
 else
  t:=c.token_secret;s:=c.signature_secret;perform vault.update_secret(t,p_token);perform vault.update_secret(s,p_secret);
 end if;
 insert into public.pp_line_channels(school_id,bot_id,bot_name,add_url,token_secret,signature_secret)
 values(p_school,p_bot,p_name,p_url,t,s) on conflict(school_id) do update set bot_id=excluded.bot_id,bot_name=excluded.bot_name,add_url=excluded.add_url,verified=false,enabled=false,updated_at=now();
end;$$;
create unique index if not exists pp_line_one_school_per_bot on public.pp_line_channels(bot_id);
create or replace function public.pp_line_credentials(p_school uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('bot_id',c.bot_id,'token',t.decrypted_secret,'secret',s.decrypted_secret)
 from public.pp_line_channels c join vault.decrypted_secrets t on t.id=c.token_secret join vault.decrypted_secrets s on s.id=c.signature_secret where school_id=p_school;
$$;
create or replace function public.pp_line_verify_channel(p_school uuid) returns void language sql security definer set search_path='' as $$update public.pp_line_channels set verified=true where school_id=p_school$$;
create or replace function public.pp_line_connect(p_school uuid,p_code text,p_user text,p_event text) returns boolean language plpgsql security definer set search_path='' as $$
declare f public.pp_family_links;code public.pp_line_link_codes;
begin
 if p_user !~ '^U[0-9a-f]{32}$' or p_code !~ '^CG-[A-F0-9]{32}$' or length(p_event) not between 1 and 128 then return false;end if;
 select * into code from public.pp_line_link_codes where code_hash=encode(sha256(convert_to(p_code,'UTF8')),'hex') and expires_at>now() for update;
 if not found then return false;end if;
 select * into f from public.pp_family_links where id=code.link_id and school_id=p_school and kind='parent' and active for update;
 if not found or not exists(select 1 from public.pp_line_channels where school_id=p_school and verified and enabled) then return false;end if;
 insert into public.pp_line_events(school_id,event_id) values(p_school,p_event) on conflict do nothing;
 if not found then return false;end if;
 -- Reconnecting never sends old queued messages to a newly connected account.
 update public.pp_line_outbox set status='cancelled',last_error='PARENT_RECONNECTED' where link_id=f.id and status in ('pending','sending');
 insert into public.pp_line_subscriptions(link_id,school_id,line_user) values(f.id,p_school,p_user)
 on conflict(link_id) do update set line_user=excluded.line_user,active=true,connected_at=now();
 delete from public.pp_line_link_codes where link_id=f.id;
 return true;
end;$$;
create or replace function public.pp_line_unfollow(p_school uuid,p_user text,p_event text) returns void language plpgsql security definer set search_path='' as $$
begin
 insert into public.pp_line_events(school_id,event_id) values(p_school,p_event) on conflict do nothing;
 if not found then return;end if;
 update public.pp_line_subscriptions set active=false where school_id=p_school and line_user=p_user;
 update public.pp_line_outbox set status='cancelled',last_error='LINE_UNFOLLOWED' where status in ('pending','sending') and link_id in (select link_id from public.pp_line_subscriptions where school_id=p_school and line_user=p_user);
end;$$;
create or replace function public.pp_line_enqueue() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not new.published then
  update public.pp_line_outbox set status='cancelled',last_error='ENTRY_UNPUBLISHED' where entry_id=new.id and status='pending';
  return new;
 end if;
 -- No backfill: only parents connected when the teacher publishes receive this entry.
 insert into public.pp_line_outbox(entry_id,link_id,school_id,payload)
 select new.id,f.id,new.school_id,jsonb_build_object('date',new.entry_date,'class',coalesce(nullif(new.level,''),new.class_id),'school',sc.name,'teacher',new.teacher_name,'classwork',new.classwork,'homework',new.homework,'due',new.homework_due,'reminders',new.reminders,'link',f.id)
 from public.pp_family_links f join public.pp_line_subscriptions s on s.link_id=f.id and s.active
 join public.pp_line_channels c on c.school_id=f.school_id and c.enabled and c.verified
 join public.pp_schools sc on sc.id=f.school_id
 where f.school_id=new.school_id and f.class_id=new.class_id and f.active and f.kind='parent'
 on conflict(entry_id,link_id) do update set payload=excluded.payload,status='pending',last_error='',next_attempt=now()
 where pp_line_outbox.attempts=0 and pp_line_outbox.status in ('pending','cancelled');
 return new;
end;$$;
drop trigger if exists pp_line_enqueue on public.pp_communication_entries;
create trigger pp_line_enqueue after insert or update on public.pp_communication_entries for each row execute function public.pp_line_enqueue();
create or replace function public.pp_line_claim() returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 update public.pp_line_outbox set status='failed',last_error='RETRY_WINDOW_EXPIRED' where status in ('pending','sending') and (created_at<now()-interval '23 hours' or attempts>=5) and next_attempt<=now();
 update public.pp_line_outbox q set status='cancelled',last_error='ACCESS_OR_CONNECTION_REMOVED' where q.status in ('pending','sending') and not exists(
  select 1 from public.pp_family_links f join public.pp_line_subscriptions s on s.link_id=f.id and s.active join public.pp_line_channels c on c.school_id=f.school_id and c.enabled and c.verified
  join public.pp_communication_entries e on e.id=q.entry_id and e.published where f.id=q.link_id and f.active and f.kind='parent' and f.school_id=q.school_id);
 with picked as (select id from public.pp_line_outbox where status in ('pending','sending') and next_attempt<=now() order by created_at for update skip locked limit 10),
 claimed as (update public.pp_line_outbox q set status='sending',attempts=attempts+1,next_attempt=now()+interval '2 minutes',lease_id=gen_random_uuid() from picked where q.id=picked.id returning q.*)
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'lease',q.lease_id,'payload',q.payload,'to',s.line_user,'school',q.school_id)),'[]') into result from claimed q join public.pp_line_subscriptions s on s.link_id=q.link_id;
 return result;
end;$$;
create or replace function public.pp_line_delivery_current(p_id uuid,p_lease uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.pp_line_outbox q join public.pp_family_links f on f.id=q.link_id and f.active and f.kind='parent'
 join public.pp_line_subscriptions s on s.link_id=f.id and s.active join public.pp_line_channels c on c.school_id=f.school_id and c.enabled and c.verified
 join public.pp_communication_entries e on e.id=q.entry_id and e.published where q.id=p_id and q.lease_id=p_lease and q.status='sending');
$$;
create or replace function public.pp_line_finish(p_id uuid,p_lease uuid,p_status text,p_error text) returns void language plpgsql security definer set search_path='' as $$
begin
 if p_status not in ('accepted','pending','failed','cancelled') then raise exception 'INVALID_STATUS';end if;
 update public.pp_line_outbox set status=case when p_status='pending' and attempts>=5 then 'failed' else p_status end,
 accepted_at=case when p_status='accepted' then now() else null end,last_error=left(coalesce(p_error,''),80),next_attempt=now()+make_interval(secs=>least(3600,60*(2^attempts)::integer))
 where id=p_id and lease_id=p_lease and status='sending';
end;$$;
create or replace function public.pp_line_worker_authorized(p_key text) returns boolean language sql stable security definer set search_path='' as $$
 select length(p_key)=64 and exists(select 1 from vault.decrypted_secrets where name='pp_line_worker_key' and encode(sha256(convert_to(decrypted_secret,'UTF8')),'hex')=encode(sha256(convert_to(p_key,'UTF8')),'hex'));
$$;
-- Pin grants explicitly; newly created security-definer functions default to PUBLIC execution.
do $$declare fn record;begin
 for fn in select p.oid::regprocedure signature,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'pp_line_%' loop
  execute format('revoke all on function %s from public,anon,authenticated',fn.signature);
  if fn.proname in ('pp_line_version','pp_line_config','pp_line_parent_status','pp_line_begin_link','pp_line_disconnect','pp_line_set_enabled') then
   execute format('grant execute on function %s to authenticated',fn.signature);
  elsif fn.proname not in ('pp_line_enqueue') then
   execute format('grant execute on function %s to service_role',fn.signature);
  end if;
 end loop;
end;$$;
commit;
