create extension if not exists pgcrypto;

do $$ begin
  create type trust_level as enum ('alta', 'media', 'sin_verificar');
exception
  when duplicate_object then null;
end $$;

do $$ begin
  create type offer_availability as enum ('in_stock', 'out_of_stock', 'preorder', 'unknown');
exception
  when duplicate_object then null;
end $$;

do $$ begin
  create type offer_source_type as enum ('manual', 'scraped');
exception
  when duplicate_object then null;
end $$;

create table if not exists stores (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  logo_url text,
  website_url text,
  trust_level trust_level not null default 'sin_verificar',
  is_active boolean not null default true,
  scraping_enabled boolean not null default false,
  scraping_config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  icon_name text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists brands (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  logo_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  image_url text,
  category_id uuid not null references categories(id) on delete restrict,
  brand_id uuid not null references brands(id) on delete restrict,
  is_popular boolean not null default false,
  external_ids jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists offers (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  store_id uuid not null references stores(id) on delete cascade,
  price numeric(12, 2) not null check (price >= 0),
  currency text not null default 'PYG',
  offer_url text not null,
  availability offer_availability not null default 'unknown',
  source_type offer_source_type not null default 'manual',
  external_id text,
  is_active boolean not null default true,
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists clicks (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid references offers(id) on delete set null,
  product_id uuid references products(id) on delete set null,
  store_id uuid references stores(id) on delete set null,
  referer text,
  user_agent text,
  ip_hash text,
  created_at timestamptz not null default now()
);

create index if not exists idx_products_category_id on products(category_id);
create index if not exists idx_products_brand_id on products(brand_id);
create index if not exists idx_products_name on products using gin (to_tsvector('simple', name));
create index if not exists idx_offers_product_id on offers(product_id);
create index if not exists idx_offers_store_id on offers(store_id);
create index if not exists idx_offers_price on offers(price);
create unique index if not exists idx_offers_product_store_url
on offers(product_id, store_id, offer_url);
create index if not exists idx_clicks_created_at on clicks(created_at);

create or replace function set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists stores_updated_at on stores;
create trigger stores_updated_at
before update on stores
for each row execute function set_updated_at();

drop trigger if exists categories_updated_at on categories;
create trigger categories_updated_at
before update on categories
for each row execute function set_updated_at();

drop trigger if exists brands_updated_at on brands;
create trigger brands_updated_at
before update on brands
for each row execute function set_updated_at();

drop trigger if exists products_updated_at on products;
create trigger products_updated_at
before update on products
for each row execute function set_updated_at();

drop trigger if exists offers_updated_at on offers;
create trigger offers_updated_at
before update on offers
for each row execute function set_updated_at();

alter table stores enable row level security;
alter table categories enable row level security;
alter table brands enable row level security;
alter table products enable row level security;
alter table offers enable row level security;
alter table clicks enable row level security;

drop policy if exists "Public active stores" on stores;
create policy "Public active stores"
on stores for select
using (is_active = true);

drop policy if exists "Public categories" on categories;
create policy "Public categories"
on categories for select
using (true);

drop policy if exists "Public brands" on brands;
create policy "Public brands"
on brands for select
using (true);

drop policy if exists "Public products" on products;
create policy "Public products"
on products for select
using (true);

drop policy if exists "Public active offers" on offers;
create policy "Public active offers"
on offers for select
using (is_active = true);

drop policy if exists "Public click tracking" on clicks;
create policy "Public click tracking"
on clicks for insert
with check (true);
