# SmartPantry

Smart pantry app: track what is in the kitchen, see which recipes it already
covers, and build the cheapest shopping basket. Persian, right-to-left UI.

- **API** — FastAPI modular monolith, `apps/api`
- **Mobile** — React + Vite + Capacitor (Android), `apps/mobile`
- **Roadmap** — [docs/UPGRADE_PROMPT.md](docs/UPGRADE_PROMPT.md) · changes in [docs/CHANGELOG.md](docs/CHANGELOG.md)
- **Docs** — [architecture](docs/ARCHITECTURE.md) · [contributing](docs/CONTRIBUTING.md) · [user guide (fa)](docs/USER_GUIDE.md) · API reference at `/docs` on a running server

## Run it

Full stack with Postgres (needs Docker):

```sh
docker compose up --build
```

API (http://localhost:8000, docs at `/docs`), Adminer (http://localhost:8080).

API without a database (in-memory repository, demo data loaded):

```sh
cd apps/api
python -m venv .venv
. .venv/Scripts/activate        # macOS/Linux: . .venv/bin/activate
pip install -e ".[dev]"
uvicorn app.main:app --reload
```

Mobile app (proxies `/api` to `127.0.0.1:8000`):

```sh
cd apps/mobile
npm install
npm run dev
```

Demo account: `demo@smartpantry.local`. Its sign-in value is the `DEMO_PASSWORD` constant in `apps/api/app/shared/users.py`.

## Commands

| Where | Command | What |
|---|---|---|
| api | `pytest -q` | Tests (memory repository) |
| api | `python scripts/migrate.py` | Migrate the database in `DATABASE_URL` |
| api | `alembic revision -m "..."` | New migration (hand-written SQL) |
| mobile | `npm test` | Vitest |
| mobile | `npm run lint` / `typecheck` / `build` | Checks |
| mobile | `npm run gen:api` | Regenerate API types after changing a backend model |
| mobile | `npm run cap:sync` | Build and sync into the Android project |

CI (`.github/workflows/ci.yml`) runs all of the above on every push and PR,
including migrations up/down on a real Postgres.

## Architecture

Each backend module owns its tables (one PostgreSQL schema per module) and may
only import the modules listed in `app/modules/registry.py`;
`tests/test_boundaries.py` enforces it. Every module has an in-memory and a
Postgres repository. `GET /architecture` lists the modules at runtime.

| Module | Owns |
|---|---|
| identity | users, refresh tokens, synced preferences |
| household | households, members and roles, invites |
| catalog | ingredient master data |
| media | stored photos |
| vision | OCR / photo inspection (writes nothing) |
| pantry | stock, batches, locations, barcodes and the inventory ledger |
| recipes | recipes, pantry coverage and cooks |
| shopping | lists, stores, prices, purchases, budget, cheapest basket |
| planner | weekly meal plan |
| assistant | chat assistant (proposes, the user confirms) |

Details in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Every error has the body `{detail, code, request_id}`; list endpoints accept
`limit`, `offset`, `sort`, `order` and return the total in `X-Total-Count`.

Configuration comes from environment variables; see [.env.example](.env.example).
