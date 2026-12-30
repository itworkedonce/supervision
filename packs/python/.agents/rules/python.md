# Python & Custom Node Guardrails

- **Environment Hygiene:** Never commit `.venv/`, `__pycache__/`, `*.pyc`, model weights (`.safetensors`, `.ckpt`, `.pt`), or large sample outputs.
- **Formatting & Linting:** Prefer `ruff check` and `ruff format` for fast feedback in `make verify-fast`.
- **Dependencies:** Keep runtime dependencies minimal and pinned in `requirements.txt` or `pyproject.toml`.
- **Reproducibility:** Document expected Python version and any external system/GPU dependencies in `docs/ARCHITECTURE.md` once the project reaches `active` stage.
