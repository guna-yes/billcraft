-- Add owner name and optional digital signature data URI to inventory_config
ALTER TABLE inventory_config
  ADD COLUMN owner_name TEXT NOT NULL DEFAULT '';
ALTER TABLE inventory_config
  ADD COLUMN owner_signature_url TEXT NOT NULL DEFAULT '';
