-- Non-destructive rollback of the READ-ONLY addition deployed on 2026-12-02.
-- Retain audit/history/configuration tables and original admin UI. No financial data is deleted.
begin;
update public.zb_settings set value=jsonb_set(value,'{mode}','"read_only"') where key='operations_stage7';
revoke execute on function public.zb_ops7_command(uuid,uuid,text,jsonb,boolean) from service_role;
-- Keep the last-administrator guard and all evidence. The deployed read-only migration
-- did not replace legacy command functions. Do not run the pending cutover script.
commit;
