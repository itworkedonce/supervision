# Supervision tasks (Python / ComfyUI / stack-agnostic)
.PHONY: doc-lint brain-sync brain-pull brain-init verify-fast verify-all

doc-lint:
	node scripts/doc-lint.mjs

brain-sync:
	node scripts/sync-notebook.mjs

brain-pull:
	node scripts/sync-notebook.mjs --pull

brain-init:
	node scripts/sync-notebook.mjs --init-vault

verify-fast: doc-lint
	@if command -v ruff >/dev/null 2>&1; then ruff check .; else echo "ruff not installed; skipping lint"; fi

verify-all: verify-fast
	@if command -v ruff >/dev/null 2>&1; then ruff format --check .; fi
	@if command -v pytest >/dev/null 2>&1; then pytest; else echo "pytest not installed; skipping tests"; fi
