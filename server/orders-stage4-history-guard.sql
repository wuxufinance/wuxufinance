-- Supabase default privileges can grant ALL to service_role on new tables.
-- Revoke these defaults explicitly, then enforce immutable order history.
begin;
revoke all on public.zb_order_events,public.zb_order_requests from service_role;
grant select,insert on public.zb_order_events,public.zb_order_requests to service_role;
create function public.zb_order4_append_only() returns trigger language plpgsql security invoker set search_path='' as $$
begin raise exception 'ORDER_HISTORY_IMMUTABLE';end $$;
create trigger zb_order_events_append_only before update or delete on public.zb_order_events for each row execute function public.zb_order4_append_only();
create trigger zb_order_requests_append_only before update or delete on public.zb_order_requests for each row execute function public.zb_order4_append_only();
revoke all on function public.zb_order4_append_only() from public,anon,authenticated;
grant execute on function public.zb_order4_append_only() to service_role;
commit;
