-- Production migration 20261129180243. Run after usdt-nowpayments.sql.
-- Safe while collection is closed: maintenance checks the private DB flag before
-- charging any opted-in renewal. This job never submits an on-chain transaction.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule(
  'wuxu-usdt-maintenance',
  '* * * * *',
  $$select public.zb_crypto_work('maintenance','{}'::jsonb);$$
);
