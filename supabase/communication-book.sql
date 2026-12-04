-- Apply after class-access.sql and family-accounts.sql. Existing school data is untouched.
begin;
create table if not exists public.pp_teacher_profiles(
 user_id uuid primary key references auth.users(id),display_name text not null check(length(trim(display_name)) between 1 and 80)
);
create table if not exists public.pp_class_communication(
 school_id uuid references public.pp_schools(id),class_id text not null,
 teacher_name text not null default '',textbook text not null default '',line_name text not null default '',line_url text not null default '',
 updated_at timestamptz not null default now(),updated_by uuid references auth.users(id),version integer not null default 1,
 primary key(school_id,class_id)
);
create table if not exists public.pp_communication_entries(
 id uuid primary key default gen_random_uuid(),school_id uuid not null references public.pp_schools(id),class_id text not null,
 entry_date date not null,level text not null default '',textbook text not null default '',
 classwork text not null default '',homework text not null default '',homework_due date,reminders text not null default '',published boolean not null default false,
 created_by uuid not null references auth.users(id),updated_by uuid not null references auth.users(id),
 created_teacher_name text not null,teacher_name text not null,updated_at timestamptz not null default now(),version integer not null default 1,
 unique(school_id,class_id,entry_date)
);
create table if not exists public.pp_teacher_activity(
 id bigint generated always as identity primary key,school_id uuid not null references public.pp_schools(id),class_id text,
 actor uuid not null references auth.users(id),teacher_name text not null,action text not null,
 occurred_at timestamptz not null default now()
);
create index if not exists pp_communication_class_date on public.pp_communication_entries(school_id,class_id,entry_date desc);
create index if not exists pp_teacher_activity_recent on public.pp_teacher_activity(school_id,class_id,occurred_at desc);
alter table public.pp_teacher_profiles enable row level security;
alter table public.pp_class_communication enable row level security;
alter table public.pp_communication_entries enable row level security;
alter table public.pp_teacher_activity enable row level security;
revoke all on public.pp_teacher_profiles,public.pp_class_communication,public.pp_communication_entries,public.pp_teacher_activity from public,anon,authenticated;
-- All reads and writes go through the scoped RPCs below; no direct client-table grants.
create or replace function public.pp_teacher_label(p_user uuid) returns text
language sql stable security definer set search_path='' as $$
 select coalesce(nullif(p.display_name,''),a.username,split_part(u.email,'@',1),'Teacher')||' · @'||coalesce(a.username,split_part(u.email,'@',1),'teacher')
 from auth.users u left join public.pp_teacher_profiles p on p.user_id=u.id left join public.pp_teacher_accounts a on a.user_id=u.id where u.id=p_user;
$$;
create or replace function public.pp_communication_version() returns integer language sql stable set search_path='' as $$select 1$$;
create or replace function public.pp_teacher_session() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.pp_password_ready() then raise exception 'PASSWORD_CHANGE_REQUIRED';end if;
 if not public.pp_is_admin() and not exists(select 1 from public.pp_memberships where user_id=auth.uid() and status='approved') then return null;end if;
 return jsonb_build_object('name',public.pp_teacher_label(auth.uid()),'display_name',coalesce((select display_name from public.pp_teacher_profiles where user_id=auth.uid()),''),'role',case when public.pp_is_admin() then 'Global admin' else 'Teacher' end);
end;$$;
create or replace function public.pp_set_teacher_name(p_name text) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if public.pp_teacher_session() is null then raise exception 'TEACHER_REQUIRED';end if;
 if p_name is null or length(trim(p_name)) not between 1 and 80 then raise exception 'INVALID_NAME';end if;
 insert into public.pp_teacher_profiles values(auth.uid(),trim(p_name)) on conflict(user_id) do update set display_name=excluded.display_name;
 return public.pp_teacher_session();
end;$$;
create or replace function public.pp_record_teacher_visit(p_school uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.pp_has_school(p_school) then raise exception 'SCHOOL_ACCESS_REQUIRED';end if;
 if not exists(select 1 from public.pp_teacher_activity where school_id=p_school and actor=auth.uid() and action='opened_school' and occurred_at>now()-interval '1 minute') then
  insert into public.pp_teacher_activity(school_id,actor,teacher_name,action) values(p_school,auth.uid(),public.pp_teacher_label(auth.uid()),'opened_school');
 end if;
end;$$;
create or replace function public.pp_save_communication_entry(p_school uuid,p_class text,p_entry jsonb,p_version integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare entry public.pp_communication_entries;ident uuid;label text;existing public.pp_communication_entries;
begin
 if not public.pp_has_class(p_school,p_class) or not public.pp_can_school(p_school,'activities') then raise exception 'PERMISSION_ACTIVITIES_REQUIRED';end if;
 if not exists(select 1 from public.pp_school_state where school_id=p_school and coalesce(data->'roster','{}') ? p_class) then raise exception 'CLASS_NOT_FOUND';end if;
 if p_entry is null or jsonb_typeof(p_entry)<>'object' or octet_length(p_entry::text)>50000 then raise exception 'INVALID_ENTRY';end if;
 if coalesce(p_entry->>'entry_date','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'INVALID_DATE';end if;
 if coalesce(trim(p_entry->>'classwork'),'')='' and coalesce(trim(p_entry->>'homework'),'')='' then raise exception 'INVALID_ENTRY';end if;
 if length(coalesce(p_entry->>'classwork',''))>8000 or length(coalesce(p_entry->>'homework',''))>8000 or length(coalesce(p_entry->>'reminders',''))>4000 or length(coalesce(p_entry->>'level',''))>120 or length(coalesce(p_entry->>'textbook',''))>120 then raise exception 'INVALID_ENTRY';end if;
 ident:=coalesce(nullif(p_entry->>'id','')::uuid,gen_random_uuid());label:=public.pp_teacher_label(auth.uid());
 select * into existing from public.pp_communication_entries where id=ident for update;
 if found then
  if existing.school_id<>p_school or existing.class_id<>p_class then raise exception 'CLASS_ACCESS_REQUIRED';end if;
  if p_version is distinct from existing.version then raise exception 'COMMUNICATION_CONFLICT';end if;
 else
  if p_version is distinct from 0 then raise exception 'COMMUNICATION_CONFLICT';end if;
 end if;
 insert into public.pp_communication_entries(id,school_id,class_id,entry_date,level,textbook,classwork,homework,homework_due,reminders,published,created_by,updated_by,created_teacher_name,teacher_name)
 values(ident,p_school,p_class,(p_entry->>'entry_date')::date,coalesce(p_entry->>'level',''),coalesce(p_entry->>'textbook',''),coalesce(p_entry->>'classwork',''),coalesce(p_entry->>'homework',''),nullif(p_entry->>'homework_due','')::date,coalesce(p_entry->>'reminders',''),coalesce((p_entry->>'published')::boolean,false),auth.uid(),auth.uid(),label,label)
 on conflict(id) do update set entry_date=excluded.entry_date,level=excluded.level,textbook=excluded.textbook,classwork=excluded.classwork,homework=excluded.homework,homework_due=excluded.homework_due,reminders=excluded.reminders,published=excluded.published,updated_by=auth.uid(),teacher_name=label,updated_at=now(),version=pp_communication_entries.version+1
 where pp_communication_entries.version=p_version and pp_communication_entries.school_id=p_school and pp_communication_entries.class_id=p_class
 returning * into entry;
 if not found then raise exception 'COMMUNICATION_CONFLICT';end if;
 insert into public.pp_teacher_activity(school_id,class_id,actor,teacher_name,action) values(p_school,p_class,auth.uid(),label,case when entry.published then 'published_entry' else 'saved_draft' end);
 return to_jsonb(entry)-array['created_by','updated_by','school_id','class_id'];
end;$$;
create or replace function public.pp_save_class_contact(p_school uuid,p_class text,p_contact jsonb,p_version integer) returns void language plpgsql security definer set search_path='' as $$
declare current_version integer;url text:=coalesce(p_contact->>'line_url','');
begin
 if not public.pp_has_class(p_school,p_class) or not public.pp_can_school(p_school,'invite') then raise exception 'PERMISSION_INVITE_REQUIRED';end if;
 if not exists(select 1 from public.pp_school_state where school_id=p_school and coalesce(data->'roster','{}') ? p_class) then raise exception 'CLASS_NOT_FOUND';end if;
 if p_contact is null or jsonb_typeof(p_contact)<>'object' or octet_length(p_contact::text)>4000 then raise exception 'INVALID_CONTACT';end if;
 if url<>'' and url !~ '^https://(line\.me|www\.line\.me|lin\.ee|page\.line\.me)/[^[:space:]]*$' then raise exception 'INVALID_LINE_URL';end if;
 if length(url)>2000 or length(coalesce(p_contact->>'teacher_name',''))>120 or length(coalesce(p_contact->>'textbook',''))>120 or length(coalesce(p_contact->>'line_name',''))>120 then raise exception 'INVALID_CONTACT';end if;
 select version into current_version from public.pp_class_communication where school_id=p_school and class_id=p_class for update;
 if coalesce(current_version,0) is distinct from p_version then raise exception 'COMMUNICATION_CONFLICT';end if;
 insert into public.pp_class_communication(school_id,class_id,teacher_name,textbook,line_name,line_url,updated_by)
 values(p_school,p_class,coalesce(p_contact->>'teacher_name',''),coalesce(p_contact->>'textbook',''),coalesce(p_contact->>'line_name',''),url,auth.uid())
 on conflict(school_id,class_id) do update set teacher_name=excluded.teacher_name,textbook=excluded.textbook,line_name=excluded.line_name,line_url=excluded.line_url,updated_by=auth.uid(),updated_at=now(),version=pp_class_communication.version+1 where pp_class_communication.version=p_version;
 if not found then raise exception 'COMMUNICATION_CONFLICT';end if;
 insert into public.pp_teacher_activity(school_id,class_id,actor,teacher_name,action) values(p_school,p_class,auth.uid(),public.pp_teacher_label(auth.uid()),'updated_contacts');
end;$$;
create or replace function public.pp_communication_data(p_school uuid,p_class text,p_staff boolean) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare entries jsonb;contact jsonb;activity jsonb;
begin
 select coalesce(jsonb_agg(to_jsonb(e)-array['created_by','updated_by','school_id','class_id'] order by e.entry_date desc),'[]') into entries
 from (select * from public.pp_communication_entries where school_id=p_school and class_id=p_class and (p_staff or published) order by entry_date desc limit 100) e;
 select to_jsonb(c)-array['school_id','class_id','updated_by'] into contact from public.pp_class_communication c where school_id=p_school and class_id=p_class;
 select coalesce(jsonb_agg(jsonb_build_object('teacher_name',a.teacher_name,'action',a.action,'occurred_at',a.occurred_at) order by a.occurred_at desc,a.id desc),'[]') into activity
 from (select * from public.pp_teacher_activity where school_id=p_school and ((class_id=p_class and (p_staff or action in ('published_entry','updated_contacts','updated_class'))) or (p_staff and class_id is null and (actor=auth.uid() or public.pp_is_admin()))) order by occurred_at desc,id desc limit 20) a;
 return jsonb_build_object('entries',entries,'contact',coalesce(contact,'{}'),'activity',activity);
end;$$;
create or replace function public.pp_class_communication_feed(p_school uuid,p_class text) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.pp_has_class(p_school,p_class) then raise exception 'CLASS_ACCESS_REQUIRED';end if;
 return public.pp_communication_data(p_school,p_class,true);
end;$$;
create or replace function public.pp_family_communication(p_link uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare link public.pp_family_links;
begin
 if not public.pp_password_ready() then raise exception 'PASSWORD_CHANGE_REQUIRED';end if;
 select * into link from public.pp_family_links where id=p_link and user_id=auth.uid() and active;
 if not found then raise exception 'LINK_REQUIRED';end if;
 return public.pp_communication_data(link.school_id,link.class_id,false);
end;$$;
-- Activity attribution comes from the authenticated writer, never a client-supplied name.
create or replace function public.pp_log_class_changes() returns trigger language plpgsql security definer set search_path='' as $$
declare class_key text;before_class jsonb;after_class jsonb;
begin
 if auth.uid() is null then return new;end if;
 for class_key in select jsonb_object_keys(coalesce(old.data->'roster','{}')||coalesce(new.data->'roster','{}')) loop
  before_class:=public.pp_project_classes(old.data,array[class_key])-array['ui','gameImportReceipts'];
  after_class:=public.pp_project_classes(new.data,array[class_key])-array['ui','gameImportReceipts'];
  if before_class is distinct from after_class then
   insert into public.pp_teacher_activity(school_id,class_id,actor,teacher_name,action) values(new.school_id,class_key,auth.uid(),public.pp_teacher_label(auth.uid()),'updated_class');
  end if;
 end loop;
 return new;
end;$$;
drop trigger if exists pp_log_class_changes on public.pp_school_state;
create trigger pp_log_class_changes after update of data on public.pp_school_state for each row execute function public.pp_log_class_changes();
create or replace function public.pp_log_work_review() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is not null and public.pp_has_class(new.school_id,new.class_id) and public.pp_can_school(new.school_id,'activities')
  and (new.score,new.maximum,new.feedback) is distinct from (old.score,old.maximum,old.feedback) then
  insert into public.pp_teacher_activity(school_id,class_id,actor,teacher_name,action) values(new.school_id,new.class_id,auth.uid(),public.pp_teacher_label(auth.uid()),'reviewed_work');
 end if;
 return new;
end;$$;
drop trigger if exists pp_log_work_review on public.pp_submissions;
create trigger pp_log_work_review after update on public.pp_submissions for each row execute function public.pp_log_work_review();
do $$declare fn regprocedure;begin
 for fn in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('pp_teacher_label','pp_communication_version','pp_teacher_session','pp_set_teacher_name','pp_record_teacher_visit','pp_save_communication_entry','pp_save_class_contact','pp_communication_data','pp_class_communication_feed','pp_family_communication','pp_log_class_changes','pp_log_work_review') loop
  execute format('revoke all on function %s from public,anon,authenticated',fn);
 end loop;
end;$$;
grant execute on function public.pp_communication_version(),public.pp_teacher_session(),public.pp_set_teacher_name(text),public.pp_record_teacher_visit(uuid),public.pp_save_communication_entry(uuid,text,jsonb,integer),public.pp_save_class_contact(uuid,text,jsonb,integer),public.pp_class_communication_feed(uuid,text),public.pp_family_communication(uuid) to authenticated;
commit;
