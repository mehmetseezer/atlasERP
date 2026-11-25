# Refactoring & Modernization Changelog

Branch: `feature/commercial-licensing-and-tenancy`

## Completed Commits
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

## Remaining Technical Debt & Deferred Items
- **Stashed WIP (System 4 — API Gateway & Webhooks):** Saved in git stash (`wip: system-4 api-gateway & webhooks (deferred to step 6)`). Needs `api_auth_middleware.ts`, `webhook_dispatcher.ts`, CORS config, and functional tests before merging.
- **System 5 — Platform Admin UI:** SuperAdmin tenant/plan management dashboard (`addons/platform_admin/`) not yet implemented.
- **Contact → Partner Unification:** Legacy controllers still query `contacts`; full migration to `partners` should be executed with a data migration script.
- **PostgreSQL Production Verification:** Current test suite executes on SQLite (`better-sqlite3`); PostgreSQL connection profile and real row-level locking (`SELECT ... FOR UPDATE`) should be validated in CI before production launch.
- **Remaining Fat Controllers:** `stock_controller.ts` (896 lines), `invoice_controller.ts` (792 lines), `sales_order_controller.ts` (759 lines), `product_controller.ts` (700 lines) should be incrementally thinned into application services.
