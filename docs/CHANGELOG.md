# Changelog

## Phase 5: recipes and catalog (mobile)

- Recipes screen with search and filters (time, difficulty, tags, "only with what
  I have", favorites, mine) and smart suggestions on the home screen.
- Recipe detail: pantry coverage, servings stepper that rescales quantities,
  nutrition per serving, favorite, rating and note, missing items to the cart.
- "I cooked it" with a preview of what leaves the pantry, and Undo from the toast.
- Cooking mode: one step at a time in large type, several timers at once that
  keep time from the wall clock, and the screen kept awake (Wake Lock).
- Personal recipe form: create, edit and delete, with ingredients, steps and
  step timers.
- Timer clocks follow the user's Persian/Latin digit setting.

## Phase 5: recipes and catalog (API)

### Catalog
- Custom ingredients per user (private, names unique against the shared catalog),
  ingredient photos and protein per unit.
- Unit conversions: built-in g/kg, ml/l, cup/tbsp/tsp, plus a per-ingredient table.

### Recipes
- Personal recipes with photo, separate steps (with timers), times, difficulty,
  tags and servings. Shared recipes are split into steps for cooking mode.
- Favorites, 1–5 rating and a personal note per recipe.
- Search and filters: text, total time, difficulty, tags, "only with what I have",
  favorites, mine. Any servings count scales the quantities.
- Basic nutrition (calories, protein, per serving).
- Cook preview, cook (FEFO, optional items skipped) and undo within 24 hours,
  which puts stock back into the same location and dates. Cooks that drop an item
  below its threshold open a shopping line.
- Missing items for a recipe, and adding them to the shopping list.
- Suggestions ranked by pantry coverage, expiring ingredients and the user's history.
- Migration `0004` (`db/recipes_pro.sql`).

## 0.2.0 — Phase 1: platform and developer experience

### API
- Settings from env: `ENVIRONMENT`, `CORS_ORIGINS`, `LOG_LEVEL`, `LOG_JSON`, `MEDIA_DIR`.
  Production refuses to start with the default or a short `AUTH_SECRET`.
- JSON logs with a per-request `X-Request-ID`, echoed in every response.
- One error body for every failure: `{detail, code, request_id}`. `detail` keeps
  its old meaning; validation errors no longer echo the submitted input.
- `/health` checks the database and returns 503 when it is down. New `/version`.
- `limit`, `offset`, `sort`, `order` on list endpoints; total in `X-Total-Count`.
  Ingredient search with `?q=`.
- Alembic migrations: `0001` baseline schema, `0002` demo seed. The container
  migrates on start (`scripts/migrate.py`) and adopts databases created before
  migrations existed.

### Mobile
- API types generated from the backend OpenAPI document (`npm run gen:api`);
  `check:api` fails when they drift.
- Vitest + Testing Library; scripts `test`, `typecheck`, `check:api`.

### Tooling
- GitHub Actions: API tests, migrations up/down on real Postgres, API health on
  Postgres, type drift check, lint, tests, build.
- `docker compose up` runs Postgres + API + Adminer.
- Root README.
