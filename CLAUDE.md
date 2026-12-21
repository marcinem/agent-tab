# Agent tab

New tab Chrome extension showing T3 Code thread status. See README.md.

## Design exceptions (owner decision, 2026-12-21)

Overrides the global design rules for this project only:
- Gradients are allowed: soft, grainy, colourful fields and shapes are the visual language.
- Slow ambient motion (breathing, drifting, floating) may loop longer than 300ms. It pauses under prefers-reduced-motion and when the tab is hidden. Interaction motion stays under 300ms.
- The status count stays small. A huge number was rejected as too distracting.

All other global design rules still apply.

## Agent roles

| Role | Model | What it does |
|------|-------|--------------|
| Orchestrator | Opus 5.5 | Briefs agents, checks their output, handles git, reports |
| Designer | Fable 5.2 (general-purpose agent) | Visual research, direction, static mockups in `design/`. Does not touch `extension/` or `host/` |
| Builder | Opus 5.5 (`builder` agent) | Implements an approved design in `extension/` and `host/`, runs `npm test` and checks 390px, dark mode and keyboard |
| Reviewer | GPT-6.2 Astra via `delegate_task` | Reviews the builder's final diff, read-only |
| Fallback reviewer | Fable 5.2 (`reviewer` agent) | When Astra can't run, and for re-checks after fixes |
