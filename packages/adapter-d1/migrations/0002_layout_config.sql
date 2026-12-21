-- Add document layout configuration JSON column to inventory_config
ALTER TABLE inventory_config
  ADD COLUMN layout_config_json TEXT NOT NULL DEFAULT '{}';
