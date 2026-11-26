# Contributing

## Setup

```sh
# API
cd apps/api
python -m venv .venv
. .venv/Scripts/activate        # macOS/Linux: . .venv/bin/activate
pip install -e ".[dev]"
pytest -q

# Mobile
cd apps/mobile
npm ci
npm test
```

`docker compose up --build` runs the whole stack on Postgres.

## Before you push

CI (`.github/workflows/ci.yml`) runs all of these checks. Run them locally first:

| Where | Command |
|---|---|
| api | `pytest -q` |
| mobile | `npm run lint`, `npm test`, `npm run build`, `npm run check:bundle` |
| mobile | `npm run check:api` (regenerates the API types and fails if they changed) |

## Rules of the codebase

- **Module boundaries.** A backend module may import only the modules listed in its `depends_on` in `app/modules/registry.py`. Anything else goes through a port that is wired up in `app/composition.py`. `tests/test_boundaries.py` will fail if you break this.
- **Two repositories.** Every repository has a memory version and a Postgres version that behave the same. Tests run on memory, and CI also starts the API on Postgres.
- **Migrations.** Write the SQL in `apps/api/db/<name>.sql`, then add a revision in `migrations/versions/NNNN_<name>.py` that calls `run_sql_file`. Give it a real `downgrade`, and update the chain in `tests/test_migrations.py`.
- **API contract.** After you change a request or response model, run `npm run gen:api` in `apps/mobile` and commit both `openapi.json` and `src/lib/api-schema.d.ts`.
- **Errors.** Raise the errors in `app/shared/errors.py`. The handlers return `{detail, code, request_id}`. User-facing messages are written in Persian.
- **Settings.** Each preference has to change what the app actually does, and needs a test that shows it.

## Commits

Use `type(scope): what changed and why it matters`. Types are `feat`, `fix`, `perf`, `ci`, `docs` and `chore`. Scopes are `api` and `mobile`. Keep each commit to one change, with its tests.
