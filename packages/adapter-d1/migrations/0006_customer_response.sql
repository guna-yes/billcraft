-- Customer's answer to a shared quote (accepted / declined, name, reason, date, total they saw)
ALTER TABLE quotes
  ADD COLUMN customer_response_json TEXT DEFAULT NULL;
-- 1 when the price or items changed after the customer answered, so they must answer again
ALTER TABLE quotes
  ADD COLUMN revised_after_response INTEGER NOT NULL DEFAULT 0;
