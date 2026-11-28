# Architecture

SmartPantry is two apps in one repository:

- `apps/api`: a FastAPI modular monolith on PostgreSQL. It can also run on an in-memory repository for tests and demos.
- `apps/mobile`: React, Vite and TanStack Query, packaged for Android with Capacitor. The UI is Persian and right-to-left.

## Backend modules

Each module owns its tables, with one PostgreSQL schema per module. A module may import only the modules listed under `depends_on` in `app/modules/registry.py`. `tests/test_boundaries.py` enforces this, and `GET /architecture` lists the boundaries at runtime.

| Module | Owns | May use | Responsibility |
|---|---|---|---|
| identity | `identity.users`, `identity.refresh_tokens`, `identity.pref_changes` | none | Accounts, sessions, synced preferences |
| household | households, members, invites | identity | Households with owner/member/guest roles and invite codes |
| media | `media.photos` | identity | Stored photos; other modules keep only the photo id |
| catalog | ingredients, unit conversions | media | Ingredient master data, custom ingredients, nutrition |
| vision | none | catalog, media | Receipt OCR and photo inspection; returns candidates, writes nothing |
| pantry | stocks, ledger, locations, batches, barcodes | identity, catalog, media | Dated batches (FEFO) and an atomic inventory ledger |
| recipes | recipes and their metadata, cook events | identity, catalog, media, pantry | Recipes, pantry coverage, cooks that can be undone, suggestions |
| shopping | lists, items, stores, prices, purchases, budget | identity, catalog | Lists, cheapest basket, purchases, budget |
| planner | meal entries | ports only | Weekly meal plan |
| assistant | none | a toolbox only | Chat assistant; every change waits for the user's confirmation |

Cross-module calls that would break the import direction go through ports. These are small protocols that the composition root (`app/composition.py`) wires together. For example, pantry reports low stock through a `LowStockSink` and does not import shopping.

Each module follows the same layout: `contracts.py` (protocols and records), `memory.py` and `postgres.py` (the two repositories), `service.py` (the rules) and `router.py` (HTTP).

## Request path

1. Middleware assigns a request id, writes a structured log line and adds security headers (HSTS in production). CORS origins come from `CORS_ORIGINS`.
2. `current_user` reads the bearer access token. The token is short-lived, 15 minutes.
3. The router calls the service, and the service calls the repository.
4. Errors are converted into `{detail, code, request_id}`.

## Sessions

- Login returns a short access token and a refresh token. Only a SHA-256 hash of each refresh token is stored.
- `POST /api/identity/refresh` spends the presented token and issues the next one in the same family. If a spent token is presented again, it is treated as leaked and the whole family is revoked.
- Logging out revokes the token. Changing the password revokes the user's other sessions.
- Login is rate-limited per client and email. Over the limit it returns `429` with a `Retry-After` header.
- On mobile, a `401` triggers one shared refresh followed by a retry. Concurrent requests wait on the same refresh, so token rotation is never mistaken for reuse.

## Uploads

Photos must be JPEG, PNG or WebP and stay under the size and pixel limits. They are decoded and saved again, which strips EXIF and GPS data and applies the orientation. The stored content type comes from the bytes, not from the client's header.

## Live sync

`GET /api/household/stream` is a Server-Sent Events stream with one `activity` event per change in the household. The client marks the affected queries stale. On reconnect it reads the current access token and refreshes it first if the stream was refused.

## Data and migrations

Migrations are hand-written SQL in `apps/api/db/*.sql`, run by Alembic revisions in `migrations/versions` and kept in one linear chain (see `tests/test_migrations.py`). CI runs upgrade, downgrade to base, and upgrade again against a real Postgres.

## Mobile

- `src/lib/api.ts` handles all HTTP: the bearer token, refresh, and errors.
- `src/lib/queries.ts` holds the TanStack Query keys and hooks. `src/lib/outbox.ts` queues writes made while offline.
- `src/prefs.ts` and `src/lib/prefsSync.ts` hold local preferences, which are synced to the server and versioned.
- The four tab screens (Home, Pantry, Recipes, Shopping) stay mounted; inactive ones are hidden with `content-visibility: hidden`, so a tab switch is a show, not a mount. Deeper screens mount while current. Settings is a side drawer (`components/SettingsDrawer.tsx`) driven by the `/settings` route.
- Styles: `modern` (default, `css/15-modern.css`) and `bloom` (`css/14-bloom.css`), both on top of the shared component CSS in `css/01–13`.
- Gate and Home load eagerly; every other screen is split into its own chunk. CI fails if the entry chunk goes over 120 kB gzip or any other chunk over 60 kB (`npm run check:bundle`).
- `src/lib/api-schema.d.ts` is generated from the backend's OpenAPI spec (`npm run gen:api`). CI fails if it is out of date.
