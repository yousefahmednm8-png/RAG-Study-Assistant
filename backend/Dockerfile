FROM python:3.12-slim

WORKDIR /app

# System deps for psycopg
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential libpq-dev && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml ./
RUN pip install --no-cache-dir uv && uv pip install --system -r pyproject.toml 2>/dev/null; \
    pip install --no-cache-dir fastapi uvicorn[standard] sqlalchemy psycopg[binary] pgvector \
      pydantic-settings python-dotenv pyjwt "pwdlib[argon2]" email-validator \
      sentence-transformers httpx google-genai

COPY . .

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]