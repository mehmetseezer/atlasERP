# Refactoring & Modernization Changelog

Release Tag: `v1.0.0-enterprise` (merged into `master`)

## Completed Enterprise Modernization Phases

### Phases 0–E (Core Architecture, Security, Integrity & Quality)
1. `4707d46` — `fix(types): resolve all TypeScript compilation errors across core and addons`
2. `297f887` — `style: format codebase with prettier and eslint --fix`
3. `4a3bb24` — `refactor(invoicing): rename FitBulutProvider to RestIntegratorProvider`
4. `b1b5964` — `feat(security): enforce auth on all addon routes, activate tenant/company middlewares and close portal IDOR`
5. `f9bc7ce` — `feat(rbac): add PermissionMiddleware, HTTP ExecutionContext guard and enforce RBAC on core ERP routes`
6. `9ad2f65` — `feat(workers): wire SalesOrderStockConsumer, OutboxRunner, Scheduler runtime and worker:outbox command`
7. `461e179` — `feat(domain): wire sales state machine and dynamic tax, stock negative guard and einvoice HTTP endpoints`
8. `6065033` — `feat(integrity): enforce atomic GL posting, immutable posted journals, multi-company schema, soft delete and prod license guard`
9. `38c62e4` — `feat(security): eliminate production mock fallbacks in e-invoice hub and enforce RBAC across all remaining 8 modules`
10. `232ea50` — `refactor(quality): add HttpContext types, extract currency rate mapper and resolve all ESLint errors to zero`
11. `97547d1` — `refactor(architecture): extract FinancialReportService, add ReferenceGuardRegistry and remove duplicate query_helper`
12. `835c839` — `docs(engineering): add permanent architecture and engineering docs with npm run verify quality gate`

### Commercial Systems 4 & 5, Core Pagination & UI/UX Standardization
13. `33e9133` — `feat(commercial): complete API Gateway & Webhooks, Platform Admin addon, core pagination and PostgreSQL profile`
14. `7ebc415` — `merge: commercial enterprise ERP v1.0.0` (tagged `v1.0.0-enterprise`)
15. `881669d` — `chore(seeder): add role-based demo users for RBAC and ERP testing`
16. `c387268` — `feat(security): filter sidebar/apps by user RBAC permissions and render 403 forbidden page`
17. `9e29a32` — `fix(views): replace unsupported logical expressions inside Edge @each tags`
18. `c0cafa7` — `fix(views): add missing atlas::components/table component`
19. `27c38f1` — `fix(stock): align transfers.edge fields, date formatting and CSRF tokens with StockTransfer model`
20. `7d47920` — `feat(ui): full-width desktop layout, reusable pagination component in table/data_table, and core pagination across ERP lists`
21. `e0db5d2` — `fix(ui): move pagination URL and page-list helpers out of Edge template into TypeScript globals`
22. `9409076` — `refactor(ui): standardize addon views onto shared layout, page_header, table, badge, empty_state and pagination components`

### Phase F (Controller Thinning, Partner Unification & PostgreSQL Verification Tooling)
- Extracted `StockTransferService` (`addons/stock/services/stock_transfer_service.ts`) out of `stock_controller.ts` (-119 lines).
- Extracted `ProductVariantService` (`addons/product/services/product_variant_service.ts`) out of `product_controller.ts` (-87 lines).
- Extracted `InvoiceApplicationService` (`addons/invoicing/services/invoice_application_service.ts`) out of `invoice_controller.ts` (-110 lines, eliminating duplicated customer invoice / vendor bill listing queries).
- Added `PartnerSyncService` (`addons/contacts/services/partner_sync_service.ts`) and `node ace contacts:migrate-to-partners` CLI command for idempotent Contact → Partner unification.
- Added `node ace db:check:pg` CLI command (`commands/db_check_pg.ts`) for pre-deployment PostgreSQL connection and `SELECT ... FOR UPDATE` verification.

## Production Cutover Checklist
- Install `pg` driver (`npm install pg`) and run `node ace db:check:pg` against the target PostgreSQL instance before switching `DB_CONNECTION=pg`.
- Run `node ace contacts:migrate-to-partners` if legacy `contacts` rows need to be synchronized into `partners`.
