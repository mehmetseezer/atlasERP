# Module Boundaries & Dependency Rules

## 1. Allowed Dependency Directions
- `addons/*` → `app/core/*` (framework and core contracts)
- `addons/*` → `addons/base/*` (master data: `User`, `Company`, `Partner`, `Currency`, `Sequence`, `Tax`)
- `addons/<module>` → declared `manifest.json` dependencies only.

## 2. Prohibited Patterns
- **No direct cross-module `db.from('<other_module_table>')` queries** inside controllers. Use `ReferenceGuardRegistry` (`app/core/utils/reference_guard.ts`) for deletion integrity checks.
- **No unguarded addon routes.** Every operational route must declare `middleware.permission('<module>.<resource>.<action>')`.
- **No production mock fallbacks.** External integrations (e.g., `RestIntegratorProvider`, `EInvoiceHubService`) must throw explicit errors (`IntegratorNotConfiguredError`) when unconfigured in production.

## 3. Cross-Module Communication Standards
- **Async Domain Integration:** Use `OutboxPublisher.publish(..., trx)` inside the originating database transaction and consume idempotently via `EventConsumer` registered on `coreOutboxWorker` in `addon.ready()`.
- **Deletion Referential Integrity:** Each active addon registers its own reference check on `referenceGuard` during `addon.ready()` and unregisters on `deactivate()`.

## 4. Accounting & Stock Invariants
- **General Ledger (`addons/invoicing/`):**
  - Journal posting (`GeneralLedgerService.createJournalFromInvoice`) runs inside a single `db.transaction()`.
  - `AccountJournalEntry` and `AccountJournalItem` enforce immutability on `status === 'posted'` records (only `matchingNumber` reconciliation updates are permitted on posted items).
  - Financial reporting (`TrialBalance`, `BalanceSheet`, `IncomeStatement`) lives in dedicated `FinancialReportService`.
- **Inventory (`addons/stock/`):**
  - `StockLedgerService` appends immutable ledger entries and atomically projects into `StockQuant` with row-locking.
  - `StockService.recordMove()` rejects non-positive quantities and enforces available stock when `enforceNoNegativeStock: true`.
