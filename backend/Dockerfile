# Build stage: uv installs the locked runtime dependencies into a virtualenv.
FROM python:3.10-slim@sha256:6ff506466f8b1e981719b468cc0023b8ef000b983cdec0eafe119d01f379e31d AS build

COPY --from=ghcr.io/astral-sh/uv:0.11.19@sha256:b46b03ddfcfbf8f547af7e9eaefdf8a39c8cebcba7c98858d3162bd28cf536f6 /uv /usr/local/bin/uv

WORKDIR /app
COPY pyproject.toml uv.lock ./
# --locked fails the build if uv.lock is out of date with pyproject.toml
RUN UV_PYTHON_DOWNLOADS=never uv sync --locked --no-dev --no-install-project --compile-bytecode --no-cache

# Runtime stage: the virtualenv and the source, without uv or pip.
FROM python:3.10-slim@sha256:6ff506466f8b1e981719b468cc0023b8ef000b983cdec0eafe119d01f379e31d

RUN pip uninstall --yes --quiet setuptools wheel pip \
    && useradd --system --uid 10001 --no-create-home app

WORKDIR /app
COPY --from=build /app/.venv .venv
COPY src src

ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONPATH=/app/src \
    PYTHONDONTWRITEBYTECODE=1

USER 10001
EXPOSE 8000

# GET /health calls no provider.
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --start-interval=2s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)"]

# 0.0.0.0 is inside the container only; docker-compose.yml publishes on 127.0.0.1.
# One process: rate limits and the token budget are held in memory.
CMD ["uvicorn", "job_assistant.main:app", "--host", "0.0.0.0", "--port", "8000"]
