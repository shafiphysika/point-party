-- Run after line-notifications.sql and deploying the line-notifications Edge Function.
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
do $$begin
 if not exists(select 1 from vault.decrypted_secrets where name='pp_line_worker_key') then
  perform vault.create_secret(replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),'pp_line_worker_key','ClassGrove private LINE dispatch credential');
 end if;
end;$$;
create or replace function public.pp_line_run_dispatch() returns void language plpgsql security definer set search_path='' as $$
declare key text;
begin
 -- Webhook identifiers and expired linking codes are operational, not a message archive.
 delete from public.pp_line_events where created_at<now()-interval '7 days';
 delete from public.pp_line_link_codes where expires_at<now()-interval '1 day';
 delete from public.pp_line_outbox where status in ('accepted','failed','cancelled') and created_at<now()-interval '30 days';
 if not exists(select 1 from public.pp_line_outbox where status in ('pending','sending') and next_attempt<=now()) then return;end if;
 select decrypted_secret into key from vault.decrypted_secrets where name='pp_line_worker_key';
 perform net.http_post(url:='https://wbqmmorxibobndpfxwbz.supabase.co/functions/v1/line-notifications',
  headers:=jsonb_build_object('Content-Type','application/json','x-worker-key',key),body:='{"action":"dispatch"}'::jsonb,timeout_milliseconds:=60000);
end;$$;
revoke all on function public.pp_line_run_dispatch() from public,anon,authenticated,service_role;
do $$begin
 if not exists(select 1 from cron.job where jobname='classgrove-line-daily-updates') then
  perform cron.schedule('classgrove-line-daily-updates','* * * * *','select public.pp_line_run_dispatch();');
 end if;
end;$$;
commit;
