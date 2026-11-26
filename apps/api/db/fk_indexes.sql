-- Phase 10: indexes on foreign keys that had none. Deleting a custom ingredient,
-- recipe, list or store has to check (or cascade into) every referencing table;
-- without these each delete scans those tables in full.

CREATE INDEX IF NOT EXISTS barcodes_ingredient_idx ON pantry.barcodes (ingredient_id);
CREATE INDEX IF NOT EXISTS batches_ingredient_idx ON pantry.batches (ingredient_id);
CREATE INDEX IF NOT EXISTS stocks_ingredient_idx ON pantry.stocks (ingredient_id);
CREATE INDEX IF NOT EXISTS inventory_transactions_ingredient_idx ON pantry.inventory_transactions (ingredient_id);
CREATE INDEX IF NOT EXISTS inventory_transactions_recipe_idx ON pantry.inventory_transactions (recipe_id) WHERE recipe_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS meal_entries_recipe_idx ON planner.meal_entries (recipe_id);
CREATE INDEX IF NOT EXISTS cook_event_items_ingredient_idx ON recipes.cook_event_items (ingredient_id);
CREATE INDEX IF NOT EXISTS cook_events_recipe_idx ON recipes.cook_events (recipe_id) WHERE recipe_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS recipe_user_meta_recipe_idx ON recipes.recipe_user_meta (recipe_id);
CREATE INDEX IF NOT EXISTS items_ingredient_idx ON shopping.items (ingredient_id);
CREATE INDEX IF NOT EXISTS list_plans_recipe_idx ON shopping.list_plans (recipe_id);
CREATE INDEX IF NOT EXISTS purchases_list_idx ON shopping.purchases (list_id) WHERE list_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS purchases_store_idx ON shopping.purchases (store_id) WHERE store_id IS NOT NULL;
