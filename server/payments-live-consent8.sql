begin;
create table public.zb_order8_consents(order_id uuid primary key references public.zb_orders(id),user_id uuid not null references public.zb_profiles(id),terms_version text not null,immediate_content boolean not null check(immediate_content),accepted_at timestamptz not null default clock_timestamp());
alter table public.zb_order8_consents enable row level security;
revoke all on public.zb_order8_consents from public,anon,authenticated,service_role;
grant select,insert on public.zb_order8_consents to service_role;
create function public.zb_order8_record_consent() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if new.order_system_version=4 and public.zb_payment8_enabled() then
  if current_setting('wuxu.order8_terms',true) is distinct from 'accepted' then raise exception 'PURCHASE_TERMS_REQUIRED';end if;
  insert into public.zb_order8_consents(order_id,user_id,terms_version,immediate_content) values(new.id,new.user_id,new.catalog_snapshot->>'terms_version',true);
 end if;return new;end $$;
create trigger zb_order8_record_consent after insert on public.zb_orders for each row execute function public.zb_order8_record_consent();
do $patch$ declare d text;begin
 d:=pg_get_functiondef('public.zb_order4_command(uuid,uuid,text,jsonb)'::regprocedure);
 d:=replace(d,'array[''sku'',''request_key'']','array[''sku'',''request_key'',''terms_accepted'']');
 d:=replace(d,'if p_action=''create'' then','if p_action=''create'' then if public.zb_payment8_enabled() then if p_data->>''terms_accepted'' is distinct from ''true'' then raise exception ''PURCHASE_TERMS_REQUIRED'';end if;perform set_config(''wuxu.order8_terms'',''accepted'',true);end if;');
 execute d;
end $patch$;
-- Existing stage7 review table is reused; requesting a refund never transfers funds or revokes rights.
create function public.zb_payment8_refund_request(p_actor uuid,p_session uuid,p_data jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$ declare o public.zb_orders;r public.zb_ops7_refunds;amount_n bigint;begin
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
revoke all on function public.zb_order8_record_consent(),public.zb_payment8_refund_request(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.zb_order8_record_consent(),public.zb_payment8_refund_request(uuid,uuid,jsonb) to service_role;
commit;
