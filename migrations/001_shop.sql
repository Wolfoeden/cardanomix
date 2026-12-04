-- CardanoMix merch shop. Plain Postgres, applied by `npm run migrate`.

create table users (
  id uuid primary key default gen_random_uuid(),
  identity text not null unique,
  receive_address text not null,
  display_name text not null,
  is_banned boolean not null default false,
  created_at timestamptz not null default now(),
  last_login_at timestamptz not null default now()
);

create unique index users_display_name_lower_idx on users (lower(display_name));

create table auth_nonces (
  nonce text primary key,
  message text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index auth_nonces_expires_idx on auth_nonces (expires_at);

create table sessions (
  id uuid primary key,
  user_id uuid not null references users (id) on delete cascade,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index sessions_user_idx on sessions (user_id);

create table rate_limits (
  bucket text not null,
  key text not null,
  window_start timestamptz not null,
  count integer not null,
  primary key (bucket, key, window_start)
);

create table products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  collection text not null check (collection in ('cardano', 'midnight')),
  title text not null,
  description text not null,
  price_eur_cents integer not null check (price_eur_cents > 0 and price_eur_cents <= 100000000),
  active boolean not null default false,
  pod_provider text,
  pod_sku text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index products_collection_active_idx on products (collection, active);

create table product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products (id) on delete cascade,
  storage_key text not null,
  thumb_key text not null,
  position integer not null,
  created_at timestamptz not null default now()
);

create index product_images_product_idx on product_images (product_id, position);

create table variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products (id) on delete cascade,
  sku text not null,
  size text not null default '',
  color text not null default '',
  stock integer not null default 0 check (stock >= 0 and stock <= 1000000),
  active boolean not null default true,
  unique (product_id, sku)
);

create index variants_product_idx on variants (product_id);

create table shipping_rates (
  country char(2) primary key,
  name text not null,
  eur_cents integer not null check (eur_cents >= 0),
  eu boolean not null default true
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references users (id),
  status text not null check (status in (
    'awaiting_payment', 'payment_pending', 'paid', 'shipped', 'completed', 'expired', 'cancelled'
  )),
  payment_asset text not null check (payment_asset in ('ada', 'night', 'usdr')),
  asset_amount text,
  asset_unit text,
  asset_decimals integer,
  asset_rate text not null,
  goods_eur_cents integer not null,
  shipping_eur_cents integer not null,
  total_eur_cents integer not null,
  ship_name text not null,
  ship_line1 text not null,
  ship_line2 text not null default '',
  ship_postal text not null,
  ship_city text not null,
  ship_country char(2) not null,
  ship_email text not null,
  tracking_url text,
  tracking_carrier text,
  shop_address text not null,
  payment_deadline timestamptz not null,
  fulfillment text not null default 'none' check (fulfillment in ('none', 'manual', 'pod_pending')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index orders_buyer_idx on orders (buyer_id, created_at desc);
create index orders_status_idx on orders (status, payment_deadline);

create table order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders (id) on delete cascade,
  variant_id uuid references variants (id),
  title text not null,
  size text not null,
  color text not null,
  qty integer not null check (qty > 0 and qty <= 20),
  unit_eur_cents integer not null,
  pod_provider text,
  pod_sku text
);

create index order_items_order_idx on order_items (order_id);

create table order_payments (
  order_id uuid primary key references orders (id) on delete cascade,
  tx_hash text not null unique,
  tx_hex text not null,
  signed_tx_hex text,
  required_keys text not null,
  ttl_slot bigint not null,
  status text not null default 'prepared' check (status in ('prepared', 'submitted', 'confirmed', 'expired')),
  last_checked_at timestamptz,
  confirmations integer not null default 0
);

create index order_payments_status_idx on order_payments (status, last_checked_at);

-- EU shipping first. Amounts are defaults the owner can change in the admin.
insert into shipping_rates (country, name, eur_cents) values
  ('AT', 'Österreich', 690),
  ('BE', 'Belgien', 690),
  ('BG', 'Bulgarien', 890),
  ('HR', 'Kroatien', 890),
  ('CY', 'Zypern', 890),
  ('CZ', 'Tschechien', 690),
  ('DK', 'Dänemark', 890),
  ('EE', 'Estland', 890),
  ('FI', 'Finnland', 890),
  ('FR', 'Frankreich', 690),
  ('DE', 'Deutschland', 490),
  ('GR', 'Griechenland', 890),
  ('HU', 'Ungarn', 690),
  ('IE', 'Irland', 890),
  ('IT', 'Italien', 690),
  ('LV', 'Lettland', 890),
  ('LT', 'Litauen', 890),
  ('LU', 'Luxemburg', 690),
  ('MT', 'Malta', 890),
  ('NL', 'Niederlande', 690),
  ('PL', 'Polen', 690),
  ('PT', 'Portugal', 890),
  ('RO', 'Rumänien', 890),
  ('SK', 'Slowakei', 690),
  ('SI', 'Slowenien', 690),
  ('ES', 'Spanien', 690),
  ('SE', 'Schweden', 890);
