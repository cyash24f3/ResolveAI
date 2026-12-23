.PHONY: setup core model build start stop test smoke browser evaluate
PY=.venv/bin/python
core:
	uv sync --frozen --python 3.12
setup: core
	$(MAKE) model || echo "Optional model unavailable. FTS5 is available."
	$(MAKE) build || echo "UI build failed. API still available with make start."
model:
	uv sync --frozen --python 3.12 --extra semantic
	$(PY) scripts/model.py
build:
	npm ci --ignore-scripts --prefix web --no-audit --no-fund
	npm run build --prefix web
start:
	$(PY) scripts/service.py start
stop:
	$(PY) scripts/service.py stop
test:
	.venv/bin/ruff check app scripts tests evaluation
	$(PY) -m pytest -q -m 'not semantic'
smoke:
	$(PY) -m pytest -q -m semantic
browser:
	$(PY) scripts/browser.py
evaluate:
	$(PY) -m evaluation.run

.PHONY: expanded quality docker-check
expanded:
	$(PY) -m evaluation.expanded
quality:
	$(PY) -m evaluation.quality
docker-check:
	docker compose build inbox
	$(PY) scripts/check_docker.py

.PHONY: ollama
ollama:
	mkdir -p .run/ollama-home
	OLLAMA_MODELS="$(HOME)/.ollama/models" HOME="$(CURDIR)/.run/ollama-home" OLLAMA_HOST=127.0.0.1:11492 OLLAMA_NO_CLOUD=1 OLLAMA_NOPRUNE=1 ollama serve

.PHONY: guest
guest:
	npm ci --prefix web/guest --ignore-scripts --no-audit --no-fund
	web/node_modules/.bin/vite build web/guest --base ./ --outDir ../../.run/site --emptyOutDir
	$(PY) -m scripts.guest
