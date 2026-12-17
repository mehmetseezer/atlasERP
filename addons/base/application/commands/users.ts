import { ValidationError } from "@atlas/kernel";
import {
  auditDiff,
  type CommandHandlerRegistration,
  type HandlerContext,
} from "@atlas/sdk";
import {
  CreateUser,
  SetUserPassword,
  SetUserRoles,
  UpdateUser,
  UserDeactivatedV1,
  type UserDto,
} from "../../contracts/index.ts";
import { roleNotFound, userNotFound } from "../../domain/errors.ts";
import { EMAIL, ID, InputReader } from "../validate.ts";
import { AuthorizationError } from "@atlas/kernel";
import {
  assertAdminRemains,
  assertCanManageUser,
  callerIsAdmin,
  insertUser,
  invalidateAfterCommit,
  toUserDto,
  type BaseDeps,
} from "../service.ts";

type CreateUserInput = {
  readonly name: string;
  readonly email: string;
  readonly phone?: string;
  readonly password?: string;
  readonly roleIds?: readonly string[];
};

export function createUserHandler(
  deps: BaseDeps,
): CommandHandlerRegistration<CreateUserInput, UserDto> {
  return {
    command: CreateUser,
    access: { permission: "base.user.manage" },
    validate(input) {
      const r = new InputReader(input);
      const name = r.text("name", { required: true, max: 120 }) ?? "";
      const email =
        r.text("email", {
          required: true,
          max: 254,
          pattern: EMAIL,
          patternMessage: "geçerli bir e-posta değil",
        }) ?? "";
      const phone = r.text("phone", { max: 30 });
      const password = r.text("password", { max: 256 });
      const roleIds = r.list("roleIds", { pattern: ID, max: 50 });
      r.done();
      return {
        name,
        email,
        ...(phone ? { phone } : {}),
        ...(password ? { password } : {}),
        ...(roleIds.length ? { roleIds } : {}),
      };
    },
    // Kullanıcı, parolası ve rolleri tek transaction'da: biri reddedilirse hiçbiri yazılmaz.
    async handle(input, ctx) {
      const row = await insertUser(deps, input, ctx);
      if (input.password)
        await deps.credentials.setPassword(row.id, input.password);
      if (input.roleIds?.length)
        await assignRoles(deps, ctx, row.id, input.roleIds);
      return toUserDto(deps, row);
    },
  };
}

type UpdateUserInput = {
  id: string;
  version: number;
  name?: string;
  phone?: string;
  isActive?: boolean;
};

export function updateUserHandler(
  deps: BaseDeps,
): CommandHandlerRegistration<UpdateUserInput, UserDto> {
  return {
    command: UpdateUser,
    access: { permission: "base.user.manage" },
    validate(input) {
      const r = new InputReader(input);
      const id = r.text("id", { required: true, pattern: ID }) ?? "";
      const version = r.int("version", { required: true, min: 1 }) ?? 0;
      const name = r.text("name", { max: 120 });
      const phone = r.text("phone", { max: 30 });
      const isActive = r.bool("isActive");
      if (name === "") r.issues.push({ path: "name", message: "boş olamaz" });
      r.done();
      return {
        id,
        version,
        ...(name ? { name } : {}),
        ...(phone !== undefined ? { phone } : {}),
        ...(isActive !== undefined ? { isActive } : {}),
      };
    },
    async handle(input, ctx) {
      const before = await deps.t.users.findOne({ id: input.id });
      if (!before) throw userNotFound(input.id);
      await assertCanManageUser(deps, ctx, input.id);
      if (input.isActive === false && ctx.principal?.userId === input.id) {
        throw new ValidationError("Kendi hesabınızı pasife alamazsınız.", [
          { path: "isActive", message: "kendi hesabınız" },
        ]);
      }
      const patch = {
        name: input.name ?? before.name,
        phone: input.phone ?? before.phone,
        is_active:
          input.isActive === undefined
            ? before.is_active
            : input.isActive
              ? 1
              : 0,
        updated_at: ctx.now().toISOString(),
      };
      const version = await deps.t.users.updateVersioned(
        { id: input.id },
        input.version,
        patch,
      );
      const deactivated = before.is_active === 1 && patch.is_active === 0;
      if (deactivated) {
        await assertAdminRemains(deps);
        await deps.credentials.revokeSessions(input.id);
        ctx.publish(
          UserDeactivatedV1,
          { userId: input.id },
          { aggregateId: input.id },
        );
      }
      ctx.audit.resource(
        "user",
        input.id,
        auditDiff(before, { ...before, ...patch }, [
          "name",
          "phone",
          "is_active",
        ]),
      );
      invalidateAfterCommit(deps, ctx);
      return toUserDto(deps, { ...before, ...patch, version });
    },
  };
}

export function setUserPasswordHandler(
  deps: BaseDeps,
): CommandHandlerRegistration<
  { id: string; password: string; mustChange?: boolean },
  void
> {
  return {
    command: SetUserPassword,
    access: { permission: "base.user.manage" },
    validate(input) {
      const r = new InputReader(input);
      const id = r.text("id", { required: true, pattern: ID }) ?? "";
      const v = (input ?? {}) as { password?: unknown };
      if (typeof v.password !== "string" || v.password === "")
        r.issues.push({ path: "password", message: "zorunlu" });
      const mustChange = r.bool("mustChange");
      r.done();
      return {
        id,
        password: v.password as string,
        ...(mustChange !== undefined ? { mustChange } : {}),
      };
    },
    async handle(input, ctx) {
      if (!(await deps.t.users.findOne({ id: input.id })))
        throw userNotFound(input.id);
      await assertCanManageUser(deps, ctx, input.id);
      await deps.credentials.setPassword(input.id, input.password, {
        mustChange: input.mustChange ?? false,
      });
      // Parola değişince açık oturumlar kapanır (PDF 8.5).
      await deps.credentials.revokeSessions(input.id);
      ctx.audit.resource("user", input.id, {
        credentials: { after: "parola değişti" },
      });
    },
  };
}

type SetUserRolesInput = {
  readonly userId: string;
  readonly roleIds: readonly string[];
  readonly isDefault?: boolean;
};

/** Aktif şirketteki üyelik ve roller. Boş rol listesi kullanıcıyı şirketten çıkarır. */
export function setUserRolesHandler(
  deps: BaseDeps,
): CommandHandlerRegistration<SetUserRolesInput, void> {
  return {
    command: SetUserRoles,
    access: { permission: "base.user.manage" },
    validate(input) {
      const r = new InputReader(input);
      const userId = r.text("userId", { required: true, pattern: ID }) ?? "";
      const roleIds = r.list("roleIds", { pattern: ID, max: 50 });
      const isDefault = r.bool("isDefault");
      r.done();
      return {
        userId,
        roleIds,
        ...(isDefault !== undefined ? { isDefault } : {}),
      };
    },
    async handle(input, ctx) {
      if (!(await deps.t.users.findOne({ id: input.userId })))
        throw userNotFound(input.userId);
      // Şirkete yeni katılan kullanıcı için üyelik şartı yok; sistem yöneticisi hesabı yine korunur.
      await assertCanManageUser(deps, ctx, input.userId, {
        requireMembership: false,
      });
      await assignRoles(
        deps,
        ctx,
        input.userId,
        input.roleIds,
        input.isDefault,
      );
      invalidateAfterCommit(deps, ctx);
    },
  };
}

/** Aktif şirketteki rolleri ve üyeliği yazar (CreateUser ve SetUserRoles ortak). */
async function assignRoles(
  deps: BaseDeps,
  ctx: HandlerContext,
  userId: string,
  roleIds: readonly string[],
  isDefault?: boolean,
): Promise<void> {
  const companyId = ctx.companyId!;
  const admin = await callerIsAdmin(deps, ctx);
  for (const roleId of roleIds) {
    const role = await deps.t.roles.findOne({
      id: roleId,
      company_id: companyId,
    });
    if (!role) throw roleNotFound(roleId);
    if (role.is_system_admin === 1 && !admin) {
      throw new AuthorizationError(
        "Sistem yöneticisi rolünü yalnızca bir sistem yöneticisi verebilir.",
      );
    }
  }
  const before = (
    await deps.t.userRoles.find({ user_id: userId, company_id: companyId })
  )
    .map((r) => r.role_id)
    .sort();
  await deps.t.userRoles.delete({ user_id: userId, company_id: companyId });
  for (const roleId of roleIds)
    await deps.t.userRoles.insert({
      user_id: userId,
      company_id: companyId,
      role_id: roleId,
    });

  const membership = await deps.t.userCompanies.findOne({
    user_id: userId,
    company_id: companyId,
  });
  if (roleIds.length === 0) {
    if (membership)
      await deps.t.userCompanies.delete({
        user_id: userId,
        company_id: companyId,
      });
  } else {
    const hasDefault =
      (await deps.t.userCompanies.count({ user_id: userId, is_default: 1 })) >
      0;
    const makeDefault = isDefault === true || (!hasDefault && !membership);
    if (makeDefault)
      await deps.t.userCompanies.update({ user_id: userId }, { is_default: 0 });
    if (membership) {
      if (makeDefault)
        await deps.t.userCompanies.update(
          { user_id: userId, company_id: companyId },
          { is_default: 1 },
        );
    } else {
      await deps.t.userCompanies.insert({
        user_id: userId,
        company_id: companyId,
        is_default: makeDefault ? 1 : 0,
      });
    }
  }
  await assertAdminRemains(deps);
  ctx.audit.resource("user", userId, {
    [`roles:${companyId}`]: { before, after: [...roleIds].sort() },
  });
  invalidateAfterCommit(deps, ctx);
}
