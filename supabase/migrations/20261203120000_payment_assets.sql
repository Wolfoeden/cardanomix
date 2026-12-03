-- Zahlungsmittel pro Bestellung: ADA (Standard) oder ein Cardano-Token (NIGHT, USDR).
-- Bei Token-Zahlung wird die Menge beim Bestellen zum Kurs eingefroren; Preise bleiben in Lovelace.
alter table cardanomix.orders
  add column payment_asset text not null default 'ada' check (payment_asset in ('ada','night','usdr')),
  add column asset_unit text check (asset_unit ~ '^[0-9a-f]{56}([0-9a-f]{2}){0,32}$'),
  add column asset_amount numeric(38,0) check (asset_amount > 0),
  add column asset_decimals smallint check (asset_decimals between 0 and 18),
  add column asset_rate text not null default '',
  add constraint orders_asset_complete check (
    (payment_asset = 'ada' and asset_unit is null and asset_amount is null and asset_decimals is null)
    or (payment_asset <> 'ada' and asset_unit is not null and asset_amount is not null and asset_decimals is not null)
  );
