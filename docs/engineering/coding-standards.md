# Atlas ERP Engineering & Coding Standards

## 1. File & Symbol Naming
- **Files & Directories:** `snake_case` (aligned with AdonisJS 7 `indexEntities()` and `hotHook` conventions).
- **Classes, Interfaces, Types:** `PascalCase` (strictly English technical identifiers).
- **Functions & Variables:** `camelCase`.
- **Constants:** `UPPER_SNAKE_CASE`.

## 2. TypeScript & Lint Rules
- `npm run typecheck` (`tsc --noEmit`) must pass with **0 errors**.
- `npm run lint` (`eslint .`) must pass with **0 errors and 0 warnings**.
- Use `app/types/http.ts` module augmentation instead of `(ctx as any)` casts.
- Never use `isNaN`/`isFinite` globals — use `Number.isNaN` / `Number.isFinite`.
- Never access members directly off `await` expressions — bind or destructure first (`const { default: Mod } = await import(...)`).
- Never use `||` for numeric fallbacks where `0` is a valid value; use `??` or explicit `!== null && !== undefined`.

## 3. Object Mapping & DRY
- When both `create` and `update` paths populate the same domain attributes (e.g., `CurrencyRate`), centralize normalization in a single mapper helper (`buildCurrencyRateAttributes`) and use `updateOrCreate`.

## 4. Security & Authorization
- All addon routes require authentication via `AddonRouteLoader` (`middleware.auth()`).
- All operational routes enforce RBAC via `middleware.permission(...)` or `authorizeHttp(ctx, permission, resource)`.
- Company-scoped queries must use `applyCompanyScope(query, companyId)` (`app/core/utils/company_scope.ts`).
- Domain/security errors (`SecurityError`, `TenantError`, `LicenseError`) are mapped centrally in `app/exceptions/handler.ts`.

## 5. Quality Gate
Run `npm run verify` before every commit:
```bash
npm run verify # runs typecheck && lint && test
```
