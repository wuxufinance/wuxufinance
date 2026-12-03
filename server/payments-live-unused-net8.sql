-- Undo only the empty pg_net extension introduced by this stage8 worker attempt.
-- The final worker uses the private synchronous HTTP transport instead.
begin;
do $$ begin
 if exists(select 1 from net.http_request_queue) or exists(select 1 from net._http_response) then raise exception 'NET_QUEUE_NOT_EMPTY';end if;
 if position('extensions.http(' in pg_get_functiondef('public.zb_payment8_enqueue_worker()'::regprocedure))=0 then raise exception 'PRIVATE_TRANSPORT_REQUIRED';end if;
end $$;
drop extension pg_net;
commit;
