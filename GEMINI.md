# Billcraft — Project Memory & Rules

**Billcraft** is a modular, adapter-ready **Inventory, Categories, Quote-to-Bill & Payment-Tracking** toolkit targeting Tier 2/3 SMBs, built on **Cloudflare Workers + D1** (isolated DB per client project) with framework-agnostic **Web Components** (`@billcraft/ui`) for Angular (`crk-admin`), React, Next.js, or plain HTML.

## Memory & Docs (Read First)
All project knowledge lives in **`Memory/`** (model-agnostic):
- **Index:** [Memory/README.md](Memory/README.md)
- **Implementation Plan:** [Memory/implementation-plan.md](Memory/implementation-plan.md)
- **Data Model & Columns:** [Memory/data-model.md](Memory/data-model.md)
- **Architecture & Business Decisions:** [Memory/decisions.md](Memory/decisions.md)

## Rules
1. Follow **SDLC-First Development** (Requirement Analysis → Design & Planning → Confirmation Gate → Implementation & Verification).
2. Keep `Memory/` updated whenever schema, APIs, or architectural decisions change.
3. Keep `@billcraft/core` pure TypeScript (no runtime/UI dependencies) and `@billcraft/backend` decoupled via `BillcraftRepository`.
