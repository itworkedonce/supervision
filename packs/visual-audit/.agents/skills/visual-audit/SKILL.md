---
name: visual-audit
description: Performs opt-in browser and visual inspection for UI, CSS token, theme, or layout changes. Activate only when UI appearance, responsive layout, or light/dark visual polish must be verified in a browser.
---

# Visual Audit

1. **Confirm the local dev server:**
   - Verify the app is reachable (e.g., Vite dev server) or start it before inspecting.

2. **Inspect key views and states:**
   - Check default and dark themes (if supported).
   - Check desktop and narrow/mobile viewports for overflow, clipping, or broken alignment.
   - Confirm floating overlays (modals, popovers, dropdowns, tooltips) render cleanly above panels without clipping.

3. **Capture screenshots only when asked and clean up:**
   - Keep visual/screenshot checks out of routine logic or backend turns.
   - Delete any temporary screenshots or temporary theme overrides before finishing the turn.

## Gotchas

- **Opt-in only:** Never run browser inspection unasked on pure logic or documentation edits.
- **Clean workspace:** Never commit temporary screenshots or local debug artifacts.
