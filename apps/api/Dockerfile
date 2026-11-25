FROM python:3.12-slim

WORKDIR /app
COPY pyproject.toml alembic.ini ./
COPY app ./app
COPY db ./db
COPY migrations ./migrations
RUN pip install --no-cache-dir .

ENV REPOSITORY=postgres \
    ENVIRONMENT=production
EXPOSE 8000
# Apply pending migrations, then serve. On a database created by the old
# docker-entrypoint scripts, run `alembic stamp 0002` once before this.
CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 8000"]
