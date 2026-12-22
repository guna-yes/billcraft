# Billcraft — Project Memory & Rules

**Billcraft** is a modular, adapter-ready **Inventory, Categories, Quote-to-Bill & Payment-Tracking** toolkit targeting Tier 2/3 SMBs, built on **Cloudflare Workers + D1** (isolated DB per client project) with framework-agnostic **Web Components** (`@billcraft/ui`) for Angular (`crk-admin`), React, Next.js, or plain HTML.

## Memory & Docs (Read First)
All project knowledge lives in **`Memory/`** (model-agnostic):
- **Index:** [Memory/README.md](Memory/README.md)
- **Implementation Plan:** [Memory/implementation-plan.md](Memory/implementation-plan.md)
- **Data Model & Columns:** [Memory/data-model.md](Memory/data-model.md)
- **Architecture & Business Decisions:** [Memory/decisions.md](Memory/decisions.md)

## Rules
1. Follow **SDLC-First Development** (Requirement Analysis → Design & Planning → Confirmation Gate → Implementation & Testing → Verification).
2. **Test-First / Edge-Case Rigor:** Designing, developing, and testing are equally important. Never ship money, tax, discount, stock, state-machine, concurrency, or auth changes with only happy-path tests—always write unit + integration tests for edge cases, boundary limits (e.g., D1 100-parameter limit), invalid states, and failure paths (`400`/`401`/`404`/`409`/`422`), and run CI tests on every push.
3. Keep `Memory/` updated whenever schema, APIs, or architectural decisions change.
4. Keep `@guna-yes/billcraft-core` pure TypeScript (no runtime/UI dependencies) and `@guna-yes/billcraft-backend` decoupled via `BillcraftRepository`.
