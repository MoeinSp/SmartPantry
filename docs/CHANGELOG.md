# Changelog

## Phase 8: households (part 1)

### API
- New `household` module (`/api/household`). Create a household, invite with a
  short code or a `/join/<code>` link, preview an invite, join, leave.
- Roles: owner (manages members and invites), member, and read-only guest.
  The owner changes roles, removes members and can hand over ownership; an
  owner can't leave while others remain. Each user is in one household at most.
- Invites expire (1 to 30 days), have a seat count (1 to 20) and can be revoked.
  Codes avoid look-alike characters and accept lower case, dashes, spaces and
  Persian digits when typed.
- Errors from role checks come back as 403 with `code: forbidden`.
- Migration `0007` (`db/household.sql`).

### Mobile
- API types regenerated from the backend contract.

## Phase 7: meal plan and chat assistant (part 2)

### API
- Weekly meal plan (Saturday to Friday, Jalali labels): add, move and remove
  meals per day and slot, clear a week, auto-fill empty slots with suggested
  recipes, and turn the week into a weekly shopping list. Migration `0006`
  (`db/planner.sql`). The planner reaches recipes and shopping only through
  ports wired in the composition root.
- Chat assistant (`/api/assistant`). It reaches the app only through a toolbox
  of the app's own services: read tools (pantry, suggestions, the week) run at
  once, and write tools (plan the week, weekly shopping list, party shopping
  list for N guests) come back as proposals. Nothing changes until the user
  confirms, a proposal runs at most once, and a failed run is marked failed.
- Any OpenAI-compatible LLM with tool calling when one is configured; otherwise
  an offline rule model that understands the common Persian requests (including
  guest counts in Persian digits and words), so the assistant works without a key.

### Mobile
- Weekly meal plan screen (Home → برنامهٔ هفته): Saturday-to-Friday days with
  Jalali dates, previous/next week, add a meal (slot, recipe, servings), move it
  to another day or slot, remove it with Undo, auto-fill empty slots, and send
  the week to a shopping list.
- Assistant chat screen (Home → دستیار) with starter questions. Each proposed
  change shows as a card with its summary and Confirm / No buttons; after it
  runs, the card links to the plan or the shopping list.
- API types regenerated from the backend contract.

## Phase 7: machine vision (part 1, OCR and confirmation)

### API
- OCR providers you can swap through settings: Tesseract (`fas+eng`) in the Linux
  Docker image, an LLM vision provider as a second option, and winrt for Windows
  dev only.
- Receipt matching: fuzzy names against the catalog, unit conversion, the line
  price, and a confidence score from 0 to 1 for each line. The inspect response
  says which provider read the photo.

### Mobile
- The confirm screen shows a confidence badge on each line (sure / check / unsure),
  the text that was read, the line price and the receipt total.
- A line the reader didn't recognise can become a new catalog ingredient right
  there (the name comes from the receipt text), and then it is selected on that line.
- A line fixed by hand counts as sure.

## Phase 6: shopping and budget

### API
- Several shopping lists per user (daily, weekly, party, custom). The default list
  can't be deleted. Items carry a quantity, a note and a check box. Deleting an
  item returns it so the client can offer Undo.
- Planned recipes on a list, with a servings count. "Fill" adds what is below
  threshold in the pantry and what the planned recipes still need, without
  duplicating lines.
- Store comparison per list (the existing basket logic), with store coordinates
  for a map link.
- Purchases: the price actually paid, the store, and a direct move into the
  pantry with a suggested expiry date (today plus shelf life). Bought items are
  checked off the list.
- Price history per ingredient: points, store prices, latest, average and change.
- Monthly budget, plus spending by category and by month (Jalali months).
- List sharing: a read-only link and plain text, which can be revoked.
- Migration `0005` (`db/shopping_pro.sql`). Shopping reaches recipes and the
  pantry only through ports wired in the composition root.

### Mobile
- List tabs, a new-list sheet, add from catalog search, and items grouped by
  category with an animated check box and Undo on delete.
- "Fill from shortages", planning a recipe with a servings count, sharing (system
  share sheet or copy).
- Checkout sheet: price paid, quantity, store, to-pantry and expiry for each item.
- Store comparison with a map link, a price-history chart, and a budget sheet with
  a meter, a per-category breakdown and a six-month chart.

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
