-- SmartPantry physical schema (phase 1).
-- Each PostgreSQL schema is one module boundary. Vision owns no tables:
-- it returns detections, and Pantry or Shopping commits them after confirmation.
--
-- Stock changes never clamp to zero. A cook that needs more than on-hand stock
-- rolls the transaction back, and the ledger stores the same delta that was applied.
-- The low-stock trigger inserts one open shopping line only when stock crosses
-- the threshold. A later update that is still under the threshold does not add quantity.

CREATE SCHEMA IF NOT EXISTS identity;
CREATE SCHEMA IF NOT EXISTS catalog;
CREATE SCHEMA IF NOT EXISTS media;
CREATE SCHEMA IF NOT EXISTS pantry;
CREATE SCHEMA IF NOT EXISTS recipes;
CREATE SCHEMA IF NOT EXISTS shopping;

CREATE TYPE catalog.ingredient_category AS ENUM (
    'produce',
    'dairy',
    'meat',
    'seafood',
    'grain',
    'spice',
    'pantry',
    'beverage',
    'other'
);

CREATE TYPE catalog.unit_code AS ENUM ('g', 'kg', 'ml', 'l', 'pcs');

CREATE TYPE recipes.difficulty_level AS ENUM ('easy', 'medium', 'hard');

CREATE TYPE pantry.transaction_reason AS ENUM (
    'PHOTO_COOK',
    'RESTOCK_PHOTO',
    'RECEIPT',
    'MANUAL'
);

CREATE TABLE identity.users (
    user_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    display_name VARCHAR(120) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE catalog.ingredients (
    ingredient_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name_fa VARCHAR(120) NOT NULL UNIQUE,
    name_en VARCHAR(120),
    category catalog.ingredient_category NOT NULL,
    unit catalog.unit_code NOT NULL,
    calories_per_unit NUMERIC(10, 2) CHECK (calories_per_unit IS NULL OR calories_per_unit >= 0),
    default_shelf_life_days INTEGER CHECK (
        default_shelf_life_days IS NULL OR default_shelf_life_days >= 0
    )
);

CREATE TABLE media.photos (
    photo_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES identity.users (user_id) ON DELETE CASCADE,
    storage_key VARCHAR(255) NOT NULL UNIQUE,
    content_type VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE pantry.stocks (
    pantry_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES identity.users (user_id) ON DELETE CASCADE,
    ingredient_id BIGINT NOT NULL REFERENCES catalog.ingredients (ingredient_id) ON DELETE RESTRICT,
    quantity NUMERIC(12, 3) NOT NULL CHECK (quantity >= 0),
    min_threshold NUMERIC(12, 3) NOT NULL DEFAULT 1 CHECK (min_threshold >= 0),
    expiration_date DATE,
    last_updated TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (user_id, ingredient_id)
);

CREATE TABLE recipes.recipes (
    recipe_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    author_id BIGINT REFERENCES identity.users (user_id) ON DELETE SET NULL,
    title VARCHAR(120) NOT NULL,
    prep_time_min SMALLINT NOT NULL CHECK (prep_time_min >= 0),
    cook_time_min SMALLINT NOT NULL CHECK (cook_time_min >= 0),
    is_custom BOOLEAN NOT NULL DEFAULT FALSE,
    difficulty recipes.difficulty_level NOT NULL DEFAULT 'easy',
    instructions TEXT
);

CREATE TABLE recipes.recipe_ingredients (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    recipe_id BIGINT NOT NULL REFERENCES recipes.recipes (recipe_id) ON DELETE CASCADE,
    ingredient_id BIGINT NOT NULL REFERENCES catalog.ingredients (ingredient_id) ON DELETE RESTRICT,
    required_qty NUMERIC(12, 3) NOT NULL CHECK (required_qty > 0),
    is_optional BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (recipe_id, ingredient_id)
);

CREATE TABLE pantry.inventory_transactions (
    tx_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES identity.users (user_id) ON DELETE CASCADE,
    ingredient_id BIGINT NOT NULL REFERENCES catalog.ingredients (ingredient_id) ON DELETE RESTRICT,
    recipe_id BIGINT REFERENCES recipes.recipes (recipe_id) ON DELETE SET NULL,
    delta_qty NUMERIC(12, 3) NOT NULL CHECK (delta_qty <> 0),
    photo_id BIGINT REFERENCES media.photos (photo_id) ON DELETE SET NULL,
    reason pantry.transaction_reason NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT inventory_transactions_sign_matches_reason CHECK (
        (reason = 'PHOTO_COOK' AND delta_qty < 0)
        OR (reason IN ('RESTOCK_PHOTO', 'RECEIPT') AND delta_qty > 0)
        OR reason = 'MANUAL'
    )
);

CREATE TABLE shopping.items (
    item_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES identity.users (user_id) ON DELETE CASCADE,
    ingredient_id BIGINT NOT NULL REFERENCES catalog.ingredients (ingredient_id) ON DELETE RESTRICT,
    qty_needed NUMERIC(12, 3) NOT NULL CHECK (qty_needed > 0),
    is_bought BOOLEAN NOT NULL DEFAULT FALSE,
    is_auto_generated BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- One open line per ingredient. Bought history can repeat.
CREATE UNIQUE INDEX items_one_open_line_per_ingredient
    ON shopping.items (user_id, ingredient_id)
    WHERE is_bought = FALSE;

CREATE TABLE shopping.stores (
    store_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    chain_brand VARCHAR(120),
    latitude NUMERIC(9, 6),
    longitude NUMERIC(9, 6),
    CONSTRAINT stores_coordinates_pair CHECK (
        (latitude IS NULL AND longitude IS NULL)
        OR (
            latitude IS NOT NULL
            AND longitude IS NOT NULL
            AND latitude BETWEEN -90 AND 90
            AND longitude BETWEEN -180 AND 180
        )
    )
);

CREATE TABLE shopping.store_prices (
    price_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    store_id BIGINT NOT NULL REFERENCES shopping.stores (store_id) ON DELETE CASCADE,
    ingredient_id BIGINT NOT NULL REFERENCES catalog.ingredients (ingredient_id) ON DELETE RESTRICT,
    unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (store_id, ingredient_id)
);

CREATE INDEX stocks_user_id_idx ON pantry.stocks (user_id);
CREATE INDEX inventory_transactions_user_created_idx
    ON pantry.inventory_transactions (user_id, created_at DESC);
CREATE INDEX recipe_ingredients_ingredient_idx ON recipes.recipe_ingredients (ingredient_id);
CREATE INDEX photos_user_id_idx ON media.photos (user_id);
CREATE INDEX store_prices_ingredient_idx ON shopping.store_prices (ingredient_id);
CREATE INDEX items_open_user_idx ON shopping.items (user_id) WHERE is_bought = FALSE;

CREATE OR REPLACE FUNCTION pantry.fn_touch_stock()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.last_updated = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_pantry_touch_stock
BEFORE UPDATE ON pantry.stocks
FOR EACH ROW
EXECUTE FUNCTION pantry.fn_touch_stock();

-- Safety net for the course schema. Application code reaches shopping through
-- the LowStockSink port and does not import that module. DO NOTHING keeps a
-- second writer from stacking quantity onto an open line.
CREATE OR REPLACE FUNCTION pantry.fn_open_low_stock_line()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_qty_needed NUMERIC(12, 3);
BEGIN
    IF NEW.quantity <= NEW.min_threshold AND OLD.quantity > OLD.min_threshold THEN
        v_qty_needed = CASE
            WHEN NEW.min_threshold > 0 THEN NEW.min_threshold * 2
            ELSE 1
        END;
        INSERT INTO shopping.items (user_id, ingredient_id, qty_needed, is_auto_generated)
        VALUES (NEW.user_id, NEW.ingredient_id, v_qty_needed, TRUE)
        ON CONFLICT (user_id, ingredient_id) WHERE is_bought = FALSE
        DO NOTHING;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_pantry_low_stock
AFTER UPDATE OF quantity ON pantry.stocks
FOR EACH ROW
EXECUTE FUNCTION pantry.fn_open_low_stock_line();

CREATE OR REPLACE PROCEDURE pantry.sp_photo_cook_deplete(
    p_user_id BIGINT,
    p_recipe_id BIGINT,
    p_photo_id BIGINT,
    p_detected_items JSONB
)
LANGUAGE plpgsql
AS $$
DECLARE
    item RECORD;
    v_current NUMERIC(12, 3);
BEGIN
    IF p_detected_items IS NULL OR jsonb_typeof(p_detected_items) <> 'array' THEN
        RAISE EXCEPTION 'detected items must be a JSON array' USING ERRCODE = '22023';
    END IF;
    IF jsonb_array_length(p_detected_items) = 0 THEN
        RAISE EXCEPTION 'detected items must not be empty' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(p_detected_items) AS x(ingredient_id BIGINT, qty NUMERIC)
        GROUP BY ingredient_id
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'duplicate ingredient in detected items' USING ERRCODE = '22023';
    END IF;

    FOR item IN
        SELECT ingredient_id, qty
        FROM jsonb_to_recordset(p_detected_items) AS x(ingredient_id BIGINT, qty NUMERIC)
        ORDER BY ingredient_id
    LOOP
        IF item.qty IS NULL OR item.qty <= 0 THEN
            RAISE EXCEPTION 'quantity must be positive for ingredient %', item.ingredient_id
                USING ERRCODE = '22023';
        END IF;

        SELECT quantity
        INTO v_current
        FROM pantry.stocks
        WHERE user_id = p_user_id AND ingredient_id = item.ingredient_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'ingredient % is not in the pantry', item.ingredient_id
                USING ERRCODE = 'P0002';
        END IF;
        IF v_current < item.qty THEN
            RAISE EXCEPTION 'insufficient stock for ingredient % (have %, need %)',
                item.ingredient_id, v_current, item.qty
                USING ERRCODE = '23514';
        END IF;

        UPDATE pantry.stocks
        SET quantity = quantity - item.qty
        WHERE user_id = p_user_id AND ingredient_id = item.ingredient_id;

        INSERT INTO pantry.inventory_transactions (
            user_id, ingredient_id, recipe_id, delta_qty, photo_id, reason
        ) VALUES (
            p_user_id, item.ingredient_id, p_recipe_id, -item.qty, p_photo_id, 'PHOTO_COOK'
        );
    END LOOP;
END;
$$;

CREATE OR REPLACE PROCEDURE pantry.sp_restock(
    p_user_id BIGINT,
    p_photo_id BIGINT,
    p_reason pantry.transaction_reason,
    p_items JSONB
)
LANGUAGE plpgsql
AS $$
DECLARE
    item RECORD;
BEGIN
    IF p_reason NOT IN ('RESTOCK_PHOTO', 'RECEIPT', 'MANUAL') THEN
        RAISE EXCEPTION 'restock reason must add stock' USING ERRCODE = '22023';
    END IF;
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'restock items must be a non-empty JSON array' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(p_items) AS x(ingredient_id BIGINT, qty NUMERIC)
        GROUP BY ingredient_id
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'duplicate ingredient in restock items' USING ERRCODE = '22023';
    END IF;

    FOR item IN
        SELECT ingredient_id, qty
        FROM jsonb_to_recordset(p_items) AS x(ingredient_id BIGINT, qty NUMERIC)
        ORDER BY ingredient_id
    LOOP
        IF item.qty IS NULL OR item.qty <= 0 THEN
            RAISE EXCEPTION 'quantity must be positive for ingredient %', item.ingredient_id
                USING ERRCODE = '22023';
        END IF;

        INSERT INTO pantry.stocks (user_id, ingredient_id, quantity)
        VALUES (p_user_id, item.ingredient_id, item.qty)
        ON CONFLICT (user_id, ingredient_id)
        DO UPDATE SET quantity = pantry.stocks.quantity + EXCLUDED.quantity;

        INSERT INTO pantry.inventory_transactions (
            user_id, ingredient_id, delta_qty, photo_id, reason
        ) VALUES (
            p_user_id, item.ingredient_id, item.qty, p_photo_id, p_reason
        );
    END LOOP;
END;
$$;

-- Coverage counts required ingredients the user does not have. Optional rows are excluded.
CREATE OR REPLACE VIEW recipes.vw_recipe_pantry_coverage AS
WITH required_items AS (
    SELECT recipe_id, COUNT(*) AS total_needed
    FROM recipes.recipe_ingredients
    WHERE is_optional = FALSE
    GROUP BY recipe_id
)
SELECT
    u.user_id,
    r.recipe_id,
    r.title,
    r.cook_time_min,
    req.total_needed,
    COUNT(ri.ingredient_id) FILTER (
        WHERE COALESCE(s.quantity, 0) >= ri.required_qty
    ) AS available_items,
    ROUND(
        (
            COUNT(ri.ingredient_id) FILTER (
                WHERE COALESCE(s.quantity, 0) >= ri.required_qty
            )::NUMERIC
            / NULLIF(req.total_needed, 0)
        ) * 100,
        1
    ) AS match_percentage
FROM identity.users AS u
CROSS JOIN recipes.recipes AS r
JOIN required_items AS req ON req.recipe_id = r.recipe_id
JOIN recipes.recipe_ingredients AS ri
    ON ri.recipe_id = r.recipe_id AND ri.is_optional = FALSE
LEFT JOIN pantry.stocks AS s
    ON s.user_id = u.user_id AND s.ingredient_id = ri.ingredient_id
GROUP BY u.user_id, r.recipe_id, r.title, r.cook_time_min, req.total_needed;

CREATE OR REPLACE FUNCTION shopping.fn_lowest_baskets(
    p_user_id BIGINT,
    p_limit INTEGER DEFAULT 3
)
RETURNS TABLE (
    store_id BIGINT,
    store_name VARCHAR,
    chain_brand VARCHAR,
    total_basket_cost NUMERIC,
    available_items_count BIGINT
)
LANGUAGE sql
STABLE
AS $$
    WITH missing_items AS (
        SELECT ingredient_id, qty_needed
        FROM shopping.items
        WHERE user_id = p_user_id AND is_bought = FALSE
    ),
    needed AS (
        SELECT COUNT(*) AS item_count FROM missing_items
    ),
    store_costs AS (
        SELECT
            s.store_id,
            s.name AS store_name,
            s.chain_brand,
            SUM(mi.qty_needed * sp.unit_price) AS total_basket_cost,
            COUNT(sp.ingredient_id) AS available_items_count
        FROM shopping.stores AS s
        JOIN shopping.store_prices AS sp ON sp.store_id = s.store_id
        JOIN missing_items AS mi ON mi.ingredient_id = sp.ingredient_id
        GROUP BY s.store_id, s.name, s.chain_brand
    )
    SELECT
        sc.store_id,
        sc.store_name,
        sc.chain_brand,
        sc.total_basket_cost,
        sc.available_items_count
    FROM store_costs AS sc
    CROSS JOIN needed AS n
    WHERE n.item_count > 0
      AND sc.available_items_count = n.item_count
    ORDER BY sc.total_basket_cost ASC, sc.store_id ASC
    LIMIT GREATEST(COALESCE(p_limit, 3), 0);
$$;
