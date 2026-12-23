FROM node:24-bookworm-slim AS ui
WORKDIR /web
COPY web/package*.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM python:3.12-slim-bookworm
COPY --from=ghcr.io/astral-sh/uv:0.9.18 /uv /bin/uv
WORKDIR /service
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --extra semantic --no-dev --no-install-project && useradd --create-home resolve && mkdir /data && chown resolve /data
COPY app/ app/
COPY --from=ui /web/dist web/dist
ENV RESOLVE_DB=/data/resolveai.sqlite RETRIEVAL=auto
USER resolve
EXPOSE 8012
CMD [".venv/bin/python","-m","uvicorn","app.main:app","--host","0.0.0.0","--port","8012","--no-access-log"]
