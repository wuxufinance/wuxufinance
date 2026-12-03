begin;
create or replace function public.zb_payment8_refund_request(p_actor uuid,p_session uuid,p_data jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$ declare o public.zb_orders;r public.zb_ops7_refunds;amount_n bigint;begin
 perform public.zb_auth_session(p_actor,p_session,'check',false);
 if p_data is null or jsonb_typeof(p_data)<>'object' or exists(select 1 from jsonb_object_keys(p_data) k where k not in ('number','reason')) or length(trim(coalesce(p_data->>'reason',''))) not between 3 and 1000 then raise exception 'INVALID_PAYMENT_REQUEST';end if;
 perform pg_advisory_xact_lock(hashtextextended('refund8:'||p_actor::text,0));
 select * into o from public.zb_orders where order_number=p_data->>'number' and user_id=p_actor and order_system_version=4 for update;
 if not found then raise exception 'ORDER_NOT_FOUND';end if;
 select sum(t.amount_atomic)::bigint into amount_n from public.zb_token_transfers t join public.zb_payment_requests p on p.id=t.request_id where p.order_id=o.id and p.environment='live' and t.environment='live' and t.canonical and t.finalized;
 if coalesce(amount_n,0)<=0 then raise exception 'PAYMENT_NOT_FOUND';end if;
 select * into r from public.zb_ops7_refunds where order_id=o.id and state<>'rejected' order by created_at limit 1;
 if not found then insert into public.zb_ops7_refunds(order_id,amount_atomic,kind,reason,actor) values(o.id,amount_n,'full',trim(p_data->>'reason'),p_actor) returning * into r;
 insert into public.zb_audit(actor,action,target,detail) values(p_actor,'refund8_requested',o.id::text,jsonb_build_object('refund_id',r.id));end if;
 return jsonb_build_object('id',r.id,'state',r.state,'created_at',r.created_at,'funds_moved',false,'rights_revoked',false);
end $$;
commit;
