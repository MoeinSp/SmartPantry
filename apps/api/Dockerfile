FROM python:3.12-slim

# Tesseract with the Persian model reads receipt photos (OCR_PROVIDER=tesseract).
RUN apt-get update \
    && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-fas tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY pyproject.toml alembic.ini ./
COPY app ./app
COPY db ./db
COPY migrations ./migrations
COPY scripts ./scripts
RUN pip install --no-cache-dir .

ENV REPOSITORY=postgres \
    ENVIRONMENT=production \
    OCR_PROVIDER=tesseract \
    OCR_LANGUAGES=fas+eng
EXPOSE 8000
# Apply pending migrations (adopting a pre-Alembic database), then serve.
CMD ["sh", "-c", "python scripts/migrate.py && uvicorn app.main:app --host 0.0.0.0 --port 8000"]
