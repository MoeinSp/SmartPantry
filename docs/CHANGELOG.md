# Changelog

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
