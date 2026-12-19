-- Prices that keep themselves current. Each price remembers where it came
-- from; a store can have a price-list link fetched every day; every update run
-- leaves one row in the log.

ALTER TABLE shopping.store_prices
    ADD COLUMN source VARCHAR(16) NOT NULL DEFAULT 'admin'
        CHECK (source IN ('admin', 'purchases', 'feed'));

CREATE TABLE shopping.price_feeds (
    store_id BIGINT PRIMARY KEY REFERENCES shopping.stores (store_id) ON DELETE CASCADE,
    url TEXT NOT NULL CHECK (url ~ '^https?://'),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    last_run_at TIMESTAMPTZ,
    last_status TEXT,
    last_count INT NOT NULL DEFAULT 0
);

CREATE TABLE shopping.price_runs (
    run_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ran_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    trigger VARCHAR(16) NOT NULL,
    from_purchases INT NOT NULL DEFAULT 0,
    from_feeds INT NOT NULL DEFAULT 0,
    note TEXT
);
