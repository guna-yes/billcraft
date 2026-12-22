# Billcraft — Root Memory Index

Modular, adapter-ready **Inventory, Categories, Quote-to-Bill & Payment-Tracking** toolkit (`@guna-yes/billcraft-core`, `@guna-yes/billcraft-backend`, `@guna-yes/billcraft-adapter-d1`, `apps/worker-api`, and `@guna-yes/billcraft-ui`).

## Memory & Rules (Read First)
- **Index:** [Memory/README.md](Memory/README.md)
- **Implementation Plan:** [Memory/implementation-plan.md](Memory/implementation-plan.md)
- **Data Model:** [Memory/data-model.md](Memory/data-model.md)
- **Architecture & Business Decisions:** [Memory/decisions.md](Memory/decisions.md)

### Rule for Any Assistant / Model
1. Read `Memory/README.md` and the relevant docs in `Memory/` before making changes.
2. **Discuss first, then code** for any non-trivial or architectural change (get explicit confirmation).
3. **Testing is Mandatory & Equal to Implementation:** Every feature or bug fix—especially involving money, tax, discounts, stock, state transitions, concurrency, or auth—must include thorough unit and integration tests for edge cases, boundary limits, and error paths before being marked done.
4. **Keep `Memory/` current:** Update `Memory/implementation-plan.md`, `Memory/data-model.md`, or `Memory/decisions.md` whenever lasting facts change.
