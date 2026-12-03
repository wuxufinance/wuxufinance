begin;
-- Protect only the queue and responses used by this signed worker.
revoke all on net.http_request_queue,net._http_response from public,anon,authenticated;
commit;
