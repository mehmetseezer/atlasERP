# Atlas ERP — System Architecture Overview

## 1. Architectural Style
Atlas ERP is a **Modular Monolith** built on **AdonisJS 7**, **Lucid ORM**, **TypeScript**, **Edge.js**, **Alpine.js**, and **Turbo**. Business capabilities are organized into 15 dynamically discovered addons under `addons/*`, orchestrated by `AddonManager` (`app/core/addons/manager.ts`).

## 2. Boot & Lifecycle Pipeline
1. `AddonProvider.register()` binds `addon.manager` as a singleton.
2. `AddonManager.boot()` executes: `SCAN → VALIDATE → RESOLVE (topological sort) → REGISTER → MOUNT → BOOT → READY`.
3. `start/routes.ts` invokes `addonManager.registerRoutes()`. Every addon route group is automatically wrapped with `middleware.auth()` inside `AddonRouteLoader`.
4. In `web` environment only, `OutboxRunner` and `ScheduleAggregator` background runners start on boot and stop gracefully on `shutdown()`.

## 3. HTTP Security & Context Pipeline (`start/kernel.ts`)
Every HTTP request passes through:
1. `bodyparser_middleware` → `session_middleware` → `shield_middleware` (CSRF, X-Frame, HSTS, nosniff)
2. `initialize_auth_middleware` → `silent_auth_middleware`
3. `tenant_context_middleware` (resolves tenant via header/domain/subdomain/query; enforces suspension `403` and trial expiration `402`; syncs license plan)
4. `company_context_middleware` (validates `x-company-id` membership or falls back to `user.defaultCompanyId`; attaches typed `ctx.activeCompanyId`)
5. `addon_guard_middleware` (enforces license plan entitlement and addon active status)
6. Route-level `middleware.auth()` + `middleware.permission(...)` (RBAC via `AuthorizationService` & Two-Tier Policies)

## 4. Core Subsystems (`app/core/`)
- **Addons (`app/core/addons/`):** Manifest discovery, dependency graph resolution, views, menus, settings, permissions, schedules.
- **Security (`app/core/security/`):** `AuthorizationService`, `PolicyRegistry`, `SecuritySynchronizer`, `ExecutionContext`, `http_guard.ts`.
- **Events (`app/core/events/`):** Transactional Outbox (`OutboxPublisher`, `OutboxWorker`, `OutboxRunner`, `EventConsumption` idempotency).
- **Licensing (`app/core/license/`):** HMAC-SHA256 signed offline/SaaS licenses, module gate, user quota, fail-fast production secret guard.
- **Tenancy (`app/core/tenancy/`):** 5-strategy `TenantResolver`, `TenantManager`, tenant-to-license synchronization.
- **Cross-Module Integrity (`app/core/utils/`):** `applyCompanyScope`, `ReferenceGuardRegistry`.

## 5. ERP Addons Inventory (15 Modules)
`base`, `contacts`, `product`, `sales`, `stock`, `invoicing`, `purchase`, `mrp`, `crm`, `helpdesk`, `hr`, `portal`, `pos`, `project`, `quality`.
