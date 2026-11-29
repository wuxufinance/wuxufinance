-- Additive USD wallet and mainnet-USDT accounting. Production starts closed.
alter table public.zb_products add column product_kind text not null default 'course' check(product_kind in ('course','membership'));
alter table public.zb_products add column period_unit text check(period_unit in ('day','month','year'));
alter table public.zb_products add column period_count integer check(period_count between 1 and 365);
alter table public.zb_products add constraint zb_product_membership_period check(product_kind<>'membership' or (period_unit is not null and period_count is not null));
alter table public.zb_orders add column settlement_verified boolean not null default false;
alter table public.zb_orders add column billing_snapshot jsonb not null default '{}';
alter table public.zb_orders add column membership_id uuid;
alter table public.zb_orders add column membership_cycle integer;
do $$ declare c record;begin
 for c in select conname from pg_constraint where conrelid='public.zb_orders'::regclass and contype='c' and pg_get_constraintdef(oid) like '%confirmed_by%' loop execute format('alter table public.zb_orders drop constraint %I',c.conname);end loop;
end $$;
alter table public.zb_orders add constraint zb_orders_verified_settlement check(status not in ('paid','refunded') or (confirmed_at is not null and (confirmed_by is not null or (settlement_verified and payment_provider in ('usdt_trc20','usdt_erc20','wallet_usd')))));
create table public.zb_payment_consents(id uuid primary key default gen_random_uuid(),user_id uuid not null references public.zb_profiles(id),policy_version text not null,context text not null check(context in ('invoice','wallet_purchase','auto_renew')),snapshot jsonb not null,created_at timestamptz not null default now());
create index zb_payment_consents_user on public.zb_payment_consents(user_id,created_at desc);
create table public.zb_wallets(user_id uuid primary key references public.zb_profiles(id),currency text not null default 'USD' check(currency='USD'),balance_minor bigint not null default 0 check(balance_minor>=0),updated_at timestamptz not null default now());
create table public.zb_wallet_journals(id uuid primary key default gen_random_uuid(),user_id uuid not null references public.zb_profiles(id),kind text not null check(kind in ('topup','purchase','renewal')),request_key text not null,amount_minor bigint not null check(amount_minor>0),order_id uuid unique references public.zb_orders(id),created_at timestamptz not null default now(),unique(user_id,request_key));
create index zb_wallet_journals_user on public.zb_wallet_journals(user_id,created_at desc);
create table public.zb_wallet_entries(journal_id uuid not null references public.zb_wallet_journals(id),account text not null,delta_minor bigint not null check(delta_minor<>0),created_at timestamptz not null default now(),primary key(journal_id,account));
create table public.zb_crypto_addresses(id uuid primary key default gen_random_uuid(),network text not null check(network in ('TRC20','ERC20')),address text not null,address_hex text not null check(address_hex~'^[a-f0-9]{40}$'),merchant_reference text not null,allocated_at timestamptz,created_at timestamptz not null default now(),unique(network,address),unique(network,address_hex));
create table public.zb_crypto_invoices(id uuid primary key default gen_random_uuid(),invoice_no text not null unique,user_id uuid not null references public.zb_profiles(id),kind text not null check(kind in ('topup','course','membership')),product_id uuid references public.zb_products(id),order_id uuid unique references public.zb_orders(id),request_key uuid not null,request_fingerprint jsonb not null,network text not null check(network in ('TRC20','ERC20')),asset text not null default 'USDT' check(asset='USDT'),usd_minor bigint not null check(usd_minor>0),rate_microusd numeric(18,0) check(rate_microusd>0),usdt_atomic numeric(30,0) check(usdt_atomic>0),address_id uuid unique references public.zb_crypto_addresses(id),recipient_address text,recipient_hex text,token_contract text not null,start_block bigint not null check(start_block>=0),consent_id uuid not null unique references public.zb_payment_consents(id),state text not null default 'pending' check(state in ('creating','pending','confirming','paid','expired','cancelled','review')),submitted_txid text,confirmed_txid text,confirmations bigint not null default 0,finality text,review_reason text,last_checked_at timestamptz,created_at timestamptz not null default now(),expires_at timestamptz not null,paid_at timestamptz,unique(user_id,request_key),check(expires_at>created_at),check(state='creating' or (rate_microusd is not null and usdt_atomic is not null and address_id is not null and recipient_address is not null and recipient_hex is not null)));
create index zb_crypto_invoices_user on public.zb_crypto_invoices(user_id,created_at desc);
create index zb_crypto_invoices_pending on public.zb_crypto_invoices(state,expires_at) where state in ('pending','confirming','expired');
create table public.zb_chain_settlements(network text not null check(network in ('TRC20','ERC20')),txid text not null,invoice_id uuid not null unique references public.zb_crypto_invoices(id),proof jsonb not null,created_at timestamptz not null default now(),primary key(network,txid));
create table public.zb_memberships(id uuid primary key default gen_random_uuid(),user_id uuid not null references public.zb_profiles(id),product_id uuid not null references public.zb_products(id),product_name text not null,product_revision integer not null,scope jsonb not null,price_minor bigint not null check(price_minor>0),period_unit text not null check(period_unit in ('day','month','year')),period_count integer not null check(period_count between 1 and 365),billing_anchor timestamptz not null,cycle_index integer not null default 0,anchor_cycle integer not null default 0,paid_through timestamptz not null,auto_renew boolean not null default false,renewal_consent_id uuid references public.zb_payment_consents(id),renewal_hold_reason text,updated_at timestamptz not null default now(),created_at timestamptz not null default now(),check(not auto_renew or renewal_consent_id is not null));
create index zb_memberships_user on public.zb_memberships(user_id,paid_through desc);
create index zb_memberships_renewal on public.zb_memberships(paid_through) where auto_renew;
alter table public.zb_orders add constraint zb_orders_membership_fk foreign key(membership_id) references public.zb_memberships(id);
create unique index zb_orders_membership_cycle on public.zb_orders(membership_id,membership_cycle) where membership_id is not null;

-- All accounting rows and consents are immutable after creation.
create function public.zb_finance_immutable() returns trigger language plpgsql security invoker set search_path='' as $$ begin raise exception 'IMMUTABLE_FINANCIAL_RECORD';end $$;
create trigger wallet_journals_immutable before update or delete on public.zb_wallet_journals for each row execute function public.zb_finance_immutable();
create trigger wallet_entries_immutable before update or delete on public.zb_wallet_entries for each row execute function public.zb_finance_immutable();
create trigger chain_settlements_immutable before update or delete on public.zb_chain_settlements for each row execute function public.zb_finance_immutable();
create trigger payment_consents_immutable before update or delete on public.zb_payment_consents for each row execute function public.zb_finance_immutable();
create function public.zb_wallet_balanced() returns trigger language plpgsql security invoker set search_path='' as $$ begin if (select count(*) from public.zb_wallet_entries where journal_id=new.journal_id)<2 or (select sum(delta_minor) from public.zb_wallet_entries where journal_id=new.journal_id)<>0 then raise exception 'UNBALANCED_JOURNAL';end if;return new;end $$;
create constraint trigger zb_wallet_balanced after insert on public.zb_wallet_entries deferrable initially deferred for each row execute function public.zb_wallet_balanced();

do $$ declare t text; begin
 foreach t in array array['zb_payment_consents','zb_wallets','zb_wallet_journals','zb_wallet_entries','zb_crypto_addresses','zb_crypto_invoices','zb_chain_settlements','zb_memberships'] loop
  execute format('alter table public.%I enable row level security',t);execute format('revoke all on public.%I from public,anon,authenticated',t);execute format('grant all on public.%I to service_role',t);
 end loop;
end $$;
insert into public.zb_settings(key,value) values('usdt_finance','{"enabled":false,"merchant_verified":false,"merchant_reference":"","quote_rate_microusd":null,"quote_expires_at":null,"topup_min_minor":null,"topup_max_minor":null,"invoice_minutes":20,"policy_version":"2026-11-29-crypto-v1"}') on conflict do nothing;
revoke all on function public.zb_finance_immutable(),public.zb_wallet_balanced() from public,anon,authenticated;
grant execute on function public.zb_finance_immutable(),public.zb_wallet_balanced() to service_role;
