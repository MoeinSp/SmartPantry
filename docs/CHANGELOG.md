# Changelog

## Unreleased

- Web: signed-out visitors to smartpantry.ir first see a public page about SmartPantry (features, how it works, Android download) with a sign-in button; `/login` opens the sign-in form directly. The Android app still opens on sign-in.
- Sign-in by SMS turns itself on once SMS.ir approves the template.
- Admin panel at `/admin` (web), for accounts with `identity.users.is_admin` (migration 0012; nobody is an admin by default). Dashboard of sign-ups and usage; stores and their prices, edited per kilo / litre / piece, with CSV download and upload; the shared ingredient catalog; and users (search, make admin, delete with everything they own). New `admin` module, `/api/admin/*`; an admin cannot remove their own admin access or delete their own account. `/api/identity/me` now says `is_admin`, and Settings shows a link to the panel for admins.
- Admin panel, phase two: the shared recipe book («کاتالوگ غذا»: add, edit, delete dishes every user sees, `/api/admin/recipes`); an admins list with «افزودن مدیر» (find an account by mobile in any form or by email, tick to make admin; `GET /api/admin/users?admins=true`); assistant settings (rules, an OpenAI-compatible model with a connection test, or the server env; stored in `admin.settings`, migration 0013; the key is never sent back); SMS status and the Android release file; and a system page (version, database size and migration, connections, uptime). The assistant now reads its model connection on every turn and falls back to the rules if the model fails. Admins get a shield button on the top bar.

## 1.6.1 (versionCode 14)

- Notifications work. Settings had the switches but nothing was ever sent; now
  the Android app plans them on the phone itself (`lib/notifications.ts`,
  `@capacitor/local-notifications`), so they arrive with the app closed and
  offline: one morning message for what nears its date (the warning days, the
  day before and the day itself), one evening reminder when something new runs
  low, and an optional Friday summary. Quiet hours are kept, a tap opens the
  right screen, and signing out clears everything planned.
- Permission is asked from a button on home or in settings, never at start-up.
  No exact-alarm permission: reminders may be a few minutes late.
- The "household activity" switch is hidden until there are push messages.
- Fixed: opening a deep link cold (`/join/CODE`, `/recipes/3`) loaded a blank
  page on the web, because assets were looked up relative to the link.

## 1.6.0 (versionCode 13)

### For the store build (Myket / Bazaar)
- The privacy policy opens inside the app (sign-in screen and Settings), and
  creating an account needs a tick on "I have read and accept the privacy
  policy", as Myket's privacy rules ask.
- The app no longer updates itself: the update check, the update dialog, the
  update channel setting and the native `UpdateInstaller` plugin are gone, and
  so is the `REQUEST_INSTALL_PACKAGES` permission. New versions come from the
  store. A small `AppInfo` plugin still reports the installed version.
  Apps up to 1.5.1 keep reading `app-release.json` as before.

### Accounts
- Forgot password: «رمزت را فراموش کردی؟» on the sign-in form sends a code to
  the account's mobile and sets a new password
  (`POST /api/identity/password/reset`); every other signed-in device is
  signed out. Without SMS on the server it explains how to get help.
- Delete account: «تنظیمات ← حذف حساب» deletes the account and everything it
  owns after the password (or typing «حذف» for accounts with no password)
  (`POST /api/identity/me/delete`). The privacy page says so.

### Prices that keep themselves current
- Once a day (`PRICE_SYNC_HOURS`, default 24; 0 turns it off) and on demand
  from the admin panel, each store price follows the median of what shoppers
  paid there in the last 45 days; with fewer than three receipts a price more
  than three times off is ignored. A store can also have a price-list link
  (CSV in the panel's download format), fetched every run. Each price
  remembers its source; the panel shows how many came from where, how many
  are older than 30 days, the last runs and each link's last result.
  Migration 0014 (`shopping.store_prices.source`, `shopping.price_feeds`,
  `shopping.price_runs`); `/api/admin/price-sync`. One run at a time across
  workers (Postgres advisory lock).

### Shops near me
- «فروشگاه‌های نزدیک من» in Compare stores: supermarkets within 3 km from
  OpenStreetMap, nearest by road with distance and minutes by car or on foot
  (OSRM), a Route button that opens a maps app on the phone (`geo:`) or
  OpenStreetMap directions on the web, and the open list's cost at shops that
  belong to a known store chain. `GET /api/shopping/nearby`. The map search
  only sees the position rounded to about 1 km (cached 12 hours) and nothing
  is stored. Android asks for approximate location only.

### Operations
- Nightly database backup: `apps/api/ops/backup.sh` (pg_dump, checked with
  `pg_restore --list`, 14 days kept, one log line per run) and
  `ops/install-backup.sh` for the cron entry; see `apps/api/ops/README.md`.
  Not installed on the server yet.

### Fixes
- The pantry's daily usage chart counted today's use under yesterday between
  midnight and 03:30 Iran time (UTC timestamps against a local date).

## 1.5.1 (versionCode 11)

### Web
- Desktop layout for the web app (`css/16-desktop.css`). From 1024px wide the
  app fills the window instead of sitting in a phone-shaped frame: the bottom
  tab bar becomes a side rail on the reading-start edge, content gets a
  centred column (detail screens a narrower one), the recipe list flows into
  columns, and bottom sheets open as centred dialogs. Sign-in and sign-up split
  the window into the form and a gradient brand panel, and the first-run tour
  is a centred card. Phones are unchanged. CSS only, so no new APK is needed.

### Sign-in with a mobile number
- New: sign in with a mobile number and a 5-digit code sent by SMS (SMS.ir
  verify API). A number without an account gets one after the person adds a
  name. Codes are stored hashed, live 2 minutes, allow 5 wrong tries, and can
  be re-sent after a minute; sends are capped per client and per number.
- Email + password stays. Signing in with a password now also takes a mobile
  number, and an account made by SMS can set its first password in Settings.
- `GET /api/identity/options` says whether this server sends codes; the gate
  only offers the phone when it does. Migration 0011 makes `email` optional,
  adds `phone`, and adds `identity.phone_codes`.

### Domain
- The site, API, APK downloads and update manifest are also served at
  https://smartpantry.ir (and www). test1.spayerx.ir keeps working, since
  installed apps up to 1.5.0 still check it for updates and call its API.
- New builds look for updates on smartpantry.ir, and the API allows it as a
  CORS origin.

## 1.5.0 (versionCode 10)

### Fixes
- Assistant «plan the week» and planner auto-fill work for a new user with an
  empty pantry: suggestions are topped up with the user's other recipes, so the
  week is filled and does not repeat two or three dishes.

### Settings drawer
- Settings is now a side drawer instead of a full screen. It sits on the
  reading-start edge (right in Persian, left in English) and opens from the gear
  button (now on every tab), by dragging from the outer 20 px of that screen
  edge, or from a `/settings` link. It closes by dragging it back, tapping the
  scrim, Escape, or the Android back button. The drag follows the finger with
  `transform` only (no React renders while dragging); a short or slow drag springs
  back, a flick or a 40% drag commits. Vertical moves, pull-to-refresh and
  swipeable rows are left alone. Household and the component gallery still open
  from it, and Back from them returns to the open drawer.
- New e2e scenarios (`e2e/drawer.e2e.ts`): open by gear and close by Back, open by
  an edge drag and close by dragging back, a vertical move or a short drag does
  not open it, scrim tap and a cold `/settings` link, household from the drawer,
  and the right edge in Persian.

### Performance
- The four tab screens stay mounted. The inactive ones use
  `content-visibility: hidden`, so a tab switch only shows a screen whose layout
  is already done, and each tab keeps its scroll position. They are mounted and
  laid out once in the background while the app is idle after start-up.
- Tabs switch on touch-down instead of on click; the tab screens and the tab bar
  are memoized, so navigation no longer re-renders the whole shell. Pull-to-refresh
  re-renders only its own indicator and moves it with `transform`.
- No fade or slide on tab switches; deeper screens slide in with a 180 ms CSS
  animation instead of a JS one.
- Removed the GPU-heavy effects: the full-screen feTurbulence grain layer with
  `mix-blend-mode`, and every `backdrop-filter` blur (top bar, tab bar, overlays).
- Measured with `scripts/perf-tabs.mjs` (built app, Pixel 7 touch, demo data,
  median of the warm switches):

  | CPU slowdown | before: content shown / fully settled | after |
  |---|---|---|
  | 6× | 91 ms / 327 ms | 43 ms / 43 ms |
  | 4× | 78 ms / 302 ms | 38 ms / 38 ms |

  First visit to each tab at 6×: Fridge 257 → 89 ms, Recipes 122 → 118 ms,
  Shopping 98 → 84 ms, Home 104 → 50 ms.

### Design
- A new default style, **Modern** (`src/css/15-modern.css`): a calm neutral canvas,
  flat white cards with hairline borders instead of stacked shadows, one accent
  colour, a full-width bottom bar with a filled pill on the current tab, 44–60 px
  touch targets, larger type with no letter-spacing on Persian, a flat pantry
  overview on Home instead of the 3D fridge, new light and dark palettes (AA
  contrast) and the four accents retuned. Nothing in it blurs, blends or uses 3D
  transforms.
- The old Classic style is retired: a saved `classic` choice (on the device or
  synced from the server) becomes `modern`. Bloom stays as the second style.
- The first-run tour uses the theme's colours; its text was near-white on the
  light background.

### Persian text
- Half-spaces (ZWNJ) where words were glued together, across the app and the
  API's user-facing messages: «قلم‌ها»، «می‌شود»، «نمی‌شود»، «علاقه‌مندی‌ها»،
  «کم‌وکسر»، «آماده‌سازی»، «بچ‌ها»، «محل‌ها»، «به‌روزرسانی»، «پیش‌فرض» and about 90
  more words (over 160 places in the app and the API). Receipt matching (`vision/matching.py`) and seed
  data are unchanged, since they match on input.

### Tools
- `scripts/perf-tabs.mjs` (tab-switch timing under CPU throttling) and
  `scripts/screenshots.mjs` (every screen, light and dark, Pixel 7).

## 1.4.4 (versionCode 9)

### Performance
- API: one shared Postgres connection pool (`psycopg_pool`) behind every
  repository, instead of a new connection per statement. `DB_POOL_MIN` /
  `DB_POOL_MAX` (default 1 / 10) size it; dropped connections are replaced before
  they are lent out.
- API: the recipe list, suggestions and recipe detail read the catalog once per
  request instead of once per recipe line (118 reads → 1 on the demo data); monthly
  spending reads purchases once for the whole range instead of once per month.
  On Postgres, `/api/recipes` went from 4.3 s to 11 ms and suggestions from 2.1 s
  to 13 ms (21 read endpoints together: 8.9 s → 0.17 s, local database).
- Mobile: with a saved session the app opens straight onto cached data; the
  session is checked in the background, and a refused token still signs out.
- Mobile: a new screen mounts on the tap instead of waiting for the old one's exit
  animation, so its data requests start right away. Tab switches with cached data
  dropped from ~280 ms to ~100 ms (4× CPU slowdown).
- Mobile: recipes and pantry items start loading on touch (pointerdown); opening
  a recipe went from ~3 s to ~0.3 s on the same throttled run.
- Mobile: animation features (motion `domMax`) load after the first paint via
  `LazyMotion`; the JS needed before the first frame is ~46 kB gzip smaller.

### Tests
- End-to-end scenarios (Playwright, real API on the memory repository) for the
  roadmap's acceptance flows, alongside the existing sign-in smoke tests:
  - Pantry: add a batch, discard the soonest-expiring one as waste; stock, waste
    report and ledger stay consistent.
  - Recipes: build a personal recipe for 2, cook it for 4 through the preview;
    the pantry drops by the scaled amounts.
  - Shopping: low stock → "Fill from low stock" → check out with the price paid →
    stock, purchase, monthly spending and price history.
  - Household: a second phone joins by invite link, adds stock, and the first
    phone's pantry shows it within 2 seconds over the live stream.
  - Assistant: plans the week and builds the weekly shopping list, each only after
    Approve; "No" leaves the lists untouched.
- Each scenario signs up its own user and runs with the English UI and Latin digits
  (`e2e/support.ts`), so the scenarios run in parallel.

## Mobile 1.4.1 – 1.4.3

- Bloom, a second app style, switchable in Settings (1.4.3).
- Bottom tab bar styles restored (1.4.2).
- Photos are shrunk to 2048 px JPEG before upload (1.4.1).
- English UI alongside Persian, with a redesigned bilingual sign-in and sign-up
  screen.
- Clearer toggles, the layout resizes for the keyboard, steadier screen transitions.

## Phase 10: quality, security, performance and release

### Security
- Short-lived access tokens with rotating refresh tokens. Reusing a spent refresh
  token revokes its whole family; logout and password change revoke too.
  Migration `0009`.
- Login rate limit per client and per email (429 with `Retry-After`), security
  headers on every response, HSTS in production.
- Uploads are re-encoded: EXIF and GPS are stripped, orientation is applied, and the
  stored type follows the real bytes.
- Mobile keeps the refresh token in Capacitor Preferences on the phone (moved once
  from `localStorage`), refreshes once on a 401 and retries, with parallel calls
  sharing one refresh. Live sync refreshes its token on reconnect.

### Performance
- Indexes on the 13 foreign keys that had none (migration `0010`).
- Screens past the gate and home load on demand: main bundle 646 kB → 322 kB
  (gzip 201 → 103 kB). CI enforces a bundle budget (entry chunk < 120 kB gzip,
  other chunks < 60 kB).

### Observability
- Sentry on the API (`SENTRY_DSN`, with auth headers, cookies and bodies scrubbed)
  and on mobile (`VITE_SENTRY_DSN`, lazy-loaded).
- Prometheus `/metrics` with route-template labels and an optional scrape token.

### Tests and release
- 85% API coverage floor in CI; Playwright smoke tests against the real API.
- Release workflow: a `v*` tag builds a signed APK and AAB, writes the stable or
  beta update manifest and publishes a GitHub release. Signing comes only from
  env/secrets. Mobile 1.3 and 1.4 shipped this way.
- Docs: architecture, contributing and a Persian user guide.

## Phase 9: notifications, settings and onboarding

### Mobile
- Full prefs model: language and region, pantry, cooking, notifications, assistant
  and update channel. Each setting changes how the app behaves, and all of them
  sync to the server.
- Settings screen covers every pref.
- Notification planner: expiry warnings, a shopping reminder and a weekly summary
  that follow the toggles and quiet hours.
- Onboarding after sign-up: four intro slides, create or join a household, pick
  diets, add the first staples.

## Phase 8: households (part 2)

### API
- Pantry, shopping lists, recipes, the meal plan and the assistant are shared
  across the household; guests are read-only.
- Live sync over SSE and a household activity feed, so each member's change
  reaches the others.
- Preferences sync across devices: versioned per-user prefs with a conflict ledger.
  Migration `0008`.

### Mobile
- Household screen: create, join by code or link, invites, roles, leave; live sync
  and the activity feed.
- Settings follow the account: prefs sync with the server, are queued while
  offline, and carry a per-device ledger id.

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
