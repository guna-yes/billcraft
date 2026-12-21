-- Add separate Terms & Conditions columns for Quotes and Bills
ALTER TABLE inventory_config
  ADD COLUMN quote_terms_and_conditions TEXT NOT NULL DEFAULT '';
ALTER TABLE inventory_config
  ADD COLUMN bill_terms_and_conditions TEXT NOT NULL DEFAULT '';
