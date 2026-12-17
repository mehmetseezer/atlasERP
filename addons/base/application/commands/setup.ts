import { AuthorizationError, ConflictError } from "@atlas/kernel";
import type { CommandHandlerRegistration } from "@atlas/sdk";
import {
  SetupInstallation,
  type SetupInput,
  type SetupResult,
} from "../../contracts/index.ts";
import { EMAIL, InputReader, readCompany } from "../validate.ts";
import {
  insertCompany,
  insertUser,
  invalidateAfterCommit,
  type BaseDeps,
} from "../service.ts";

/**
 * İlk kurulum (Base kabul kriteri 1, ilk adım): ilk şirket, sistem yöneticisi
 * rolü ve ilk yönetici. Yalnızca sistem kimliğiyle (atlas setup) ve henüz
 * hiç kullanıcı yokken çalışır.
 */
export function setupInstallationHandler(
  deps: BaseDeps,
): CommandHandlerRegistration<SetupInput, SetupResult> {
  return {
    command: SetupInstallation,
    access: { permission: "base.company.manage" },
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input);
      const c = r.nested("company");
      const company = readCompany(c);
      r.absorb("company", c);
      const a = r.nested("admin");
      const name = a.text("name", { required: true, max: 120 }) ?? "";
      const email =
        a.text("email", {
          required: true,
          max: 254,
          pattern: EMAIL,
          patternMessage: "geçerli bir e-posta değil",
        }) ?? "";
      const raw = (input as { admin?: { password?: unknown } } | null)?.admin
        ?.password;
      if (typeof raw !== "string" || raw === "")
        a.issues.push({ path: "password", message: "zorunlu" });
      r.absorb("admin", a);
      r.done();
      return { company, admin: { name, email, password: raw as string } };
    },
    async handle(input, ctx) {
      if (ctx.principal?.kind !== "system")
        throw new AuthorizationError(
          "Kurulum yalnızca komut satırından yapılabilir.",
        );
      if ((await deps.t.users.count()) > 0)
        throw new ConflictError(
          "Kurulum daha önce yapılmış: kullanıcı kayıtları var.",
        );
      const company = await insertCompany(deps, input.company, ctx);
      const nowIso = ctx.now().toISOString();
      const roleId = ctx.newId();
      await deps.t.roles.insert({
        id: roleId,
        company_id: company.id,
        name: "Sistem yöneticisi",
        description: "Bütün modüllerde bütün işlemler.",
        template_key: "system_admin",
        is_system_admin: 1,
        version: 1,
        created_at: nowIso,
        updated_at: nowIso,
      });
      const user = await insertUser(deps, input.admin, ctx);
      await deps.t.userCompanies.insert({
        user_id: user.id,
        company_id: company.id,
        is_default: 1,
      });
      await deps.t.userRoles.insert({
        user_id: user.id,
        company_id: company.id,
        role_id: roleId,
      });
      await deps.credentials.setPassword(user.id, input.admin.password);
      ctx.audit.resource("installation", company.id, {
        companyCode: { after: company.code },
        adminUserId: { after: user.id },
      });
      invalidateAfterCommit(deps, ctx);
      return { companyId: company.id, userId: user.id, roleId };
    },
  };
}
