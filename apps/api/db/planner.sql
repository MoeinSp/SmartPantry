-- Phase 7: the weekly meal plan. One row is one recipe in one meal slot of a
-- day; a slot may hold a few recipes.

CREATE SCHEMA IF NOT EXISTS planner;

CREATE TABLE planner.meal_entries (
    entry_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES identity.users (user_id) ON DELETE CASCADE,
    day DATE NOT NULL,
    slot VARCHAR(12) NOT NULL CHECK (slot IN ('breakfast', 'lunch', 'dinner', 'snack')),
    recipe_id BIGINT NOT NULL REFERENCES recipes.recipes (recipe_id) ON DELETE CASCADE,
    servings INTEGER NOT NULL DEFAULT 2 CHECK (servings BETWEEN 1 AND 50),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX meal_entries_user_day_idx ON planner.meal_entries (user_id, day);
