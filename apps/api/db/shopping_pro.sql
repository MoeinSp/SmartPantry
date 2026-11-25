-- Phase 6: several shopping lists per user (one default), notes and a checked
-- state on lines, recipes planned on a list, purchases that keep the price
-- actually paid, and a monthly budget.

CREATE TABLE shopping.lists (
    list_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES identity.users (user_id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
    kind TEXT NOT NULL DEFAULT 'custom' CHECK (kind IN ('daily', 'weekly', 'party', 'custom')),
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    share_token VARCHAR(64) UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Exactly one default list per user; low-stock lines land there.
CREATE UNIQUE INDEX lists_one_default_per_user ON shopping.lists (user_id) WHERE is_default;
CREATE INDEX lists_user_idx ON shopping.lists (user_id);

-- Every user who already has lines gets a default list, and the lines move onto it.
INSERT INTO shopping.lists (user_id, name, kind, is_default)
SELECT DISTINCT user_id, 'خرید روزانه', 'daily', TRUE FROM shopping.items;

CREATE TABLE shopping.purchases (
    purchase_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES identity.users (user_id) ON DELETE CASCADE,
    list_id BIGINT REFERENCES shopping.lists (list_id) ON DELETE SET NULL,
    store_id BIGINT REFERENCES shopping.stores (store_id) ON DELETE SET NULL,
    purchased_on DATE NOT NULL DEFAULT CURRENT_DATE,
    total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX purchases_user_day_idx ON shopping.purchases (user_id, purchased_on);

CREATE TABLE shopping.purchase_items (
    purchase_item_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    purchase_id BIGINT NOT NULL REFERENCES shopping.purchases (purchase_id) ON DELETE CASCADE,
    ingredient_id BIGINT NOT NULL REFERENCES catalog.ingredients (ingredient_id) ON DELETE RESTRICT,
    qty NUMERIC(12, 3) NOT NULL CHECK (qty > 0),
    -- NULL when the shopper did not enter what they paid.
    unit_price NUMERIC(12, 2) CHECK (unit_price IS NULL OR unit_price >= 0)
);
CREATE INDEX purchase_items_purchase_idx ON shopping.purchase_items (purchase_id);
CREATE INDEX purchase_items_ingredient_idx ON shopping.purchase_items (ingredient_id);

ALTER TABLE shopping.items
    ADD COLUMN list_id BIGINT REFERENCES shopping.lists (list_id) ON DELETE CASCADE,
    ADD COLUMN note VARCHAR(200),
    ADD COLUMN checked BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN bought_at TIMESTAMPTZ,
    ADD COLUMN purchase_id BIGINT REFERENCES shopping.purchases (purchase_id) ON DELETE SET NULL;

UPDATE shopping.items AS i
SET list_id = l.list_id
FROM shopping.lists AS l
WHERE l.user_id = i.user_id AND l.is_default;

ALTER TABLE shopping.items ALTER COLUMN list_id SET NOT NULL;

-- One open line per ingredient on each list (was: per user).
DROP INDEX shopping.items_one_open_line_per_ingredient;
CREATE UNIQUE INDEX items_one_open_line_per_list_ingredient
    ON shopping.items (list_id, ingredient_id)
    WHERE is_bought = FALSE;
CREATE INDEX items_list_idx ON shopping.items (list_id);

CREATE TABLE shopping.list_plans (
    list_id BIGINT NOT NULL REFERENCES shopping.lists (list_id) ON DELETE CASCADE,
    recipe_id BIGINT NOT NULL REFERENCES recipes.recipes (recipe_id) ON DELETE CASCADE,
    servings SMALLINT NOT NULL CHECK (servings BETWEEN 1 AND 50),
    PRIMARY KEY (list_id, recipe_id)
);

CREATE TABLE shopping.budgets (
    user_id BIGINT PRIMARY KEY REFERENCES identity.users (user_id) ON DELETE CASCADE,
    monthly_amount NUMERIC(14, 2) NOT NULL CHECK (monthly_amount > 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- The safety-net trigger now needs a list: it uses (and creates) the default
-- one, and skips an ingredient that is already open on any list of the user.
CREATE OR REPLACE FUNCTION pantry.fn_open_low_stock_line()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_qty_needed NUMERIC(12, 3);
    v_list_id BIGINT;
BEGIN
    IF NEW.quantity <= NEW.min_threshold AND OLD.quantity > OLD.min_threshold THEN
        IF EXISTS (
            SELECT 1 FROM shopping.items
            WHERE user_id = NEW.user_id AND ingredient_id = NEW.ingredient_id AND is_bought = FALSE
        ) THEN
            RETURN NEW;
        END IF;
        INSERT INTO shopping.lists (user_id, name, kind, is_default)
        VALUES (NEW.user_id, 'خرید روزانه', 'daily', TRUE)
        ON CONFLICT (user_id) WHERE is_default DO NOTHING;
        SELECT list_id INTO v_list_id
        FROM shopping.lists
        WHERE user_id = NEW.user_id AND is_default;
        v_qty_needed = CASE
            WHEN NEW.min_threshold > 0 THEN NEW.min_threshold * 2
            ELSE 1
        END;
        INSERT INTO shopping.items (user_id, list_id, ingredient_id, qty_needed, is_auto_generated)
        VALUES (NEW.user_id, v_list_id, NEW.ingredient_id, v_qty_needed, TRUE)
        ON CONFLICT (list_id, ingredient_id) WHERE is_bought = FALSE
        DO NOTHING;
    END IF;
    RETURN NEW;
END;
$$;
