import { ConflictError, ValidationError } from "@atlas/kernel";
import {
  auditDiff,
  type AuditChanges,
  type CommandHandlerRegistration,
} from "@atlas/sdk";
import { CreateRole, UpdateRole, type RoleDto } from "../../contracts/index.ts";
import { roleNotFound } from "../../domain/errors.ts";
import { ID, InputReader, PERMISSION } from "../validate.ts";
import { invalidateAfterCommit, toRoleDto, type BaseDeps } from "../service.ts";

type CreateRoleInput = {
  readonly name: string;
  readonly description?: string;
  readonly permissions: readonly string[];
};

export function createRoleHandler(
  deps: BaseDeps,
): CommandHandlerRegistration<CreateRoleInput, RoleDto> {
  return {
    command: CreateRole,
    access: { permission: "base.role.manage" },
    validate(input) {
      const r = new InputReader(input);
      const name = r.text("name", { required: true, max: 80 }) ?? "";
      const description = r.text("description", { max: 500 });
      const permissions = r.list("permissions", { pattern: PERMISSION });
      r.done();
      return { name, ...(description ? { description } : {}), permissions };
    },
    async handle(input, ctx) {
      const companyId = ctx.companyId!;
      if (
        await deps.t.roles.findOne({ company_id: companyId, name: input.name })
      ) {
        throw new ConflictError(`"${input.name}" adlı bir rol zaten var.`);
      }
      const nowIso = ctx.now().toISOString();
      const row = {
        id: ctx.newId(),
        company_id: companyId,
        name: input.name,
        description: input.description ?? "",
        template_key: "",
        is_system_admin: 0,
        version: 1,
        created_at: nowIso,
        updated_at: nowIso,
      };
      await deps.t.roles.insert(row);
      for (const permission of input.permissions)
        await deps.t.rolePermissions.insert({ role_id: row.id, permission });
      ctx.audit.resource("role", row.id, {
        permissions: { after: input.permissions },
      });
      return toRoleDto(deps, row);
    },
  };
}

type UpdateRoleInput = {
  readonly id: string;
  readonly version: number;
  readonly name?: string;
  readonly description?: string;
  readonly permissions?: readonly string[];
};

export function updateRoleHandler(
  deps: BaseDeps,
): CommandHandlerRegistration<UpdateRoleInput, RoleDto> {
  return {
    command: UpdateRole,
    access: { permission: "base.role.manage" },
    validate(input) {
      const r = new InputReader(input);
      const id = r.text("id", { required: true, pattern: ID }) ?? "";
      const version = r.int("version", { required: true, min: 1 }) ?? 0;
      const name = r.text("name", { max: 80 });
      const description = r.text("description", { max: 500 });
      const hasPermissions =
        input !== null && typeof input === "object" && "permissions" in input;
      const permissions = hasPermissions
        ? r.list("permissions", { pattern: PERMISSION })
        : undefined;
      if (name === "") r.issues.push({ path: "name", message: "boş olamaz" });
      r.done();
      return {
        id,
        version,
        ...(name ? { name } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(permissions ? { permissions } : {}),
      };
    },
    async handle(input, ctx) {
      const before = await deps.t.roles.findOne({
        id: input.id,
        company_id: ctx.companyId!,
      });
      if (!before) throw roleNotFound(input.id);
      if (before.is_system_admin === 1 && input.permissions) {
        throw new ValidationError(
          "Sistem yöneticisi rolü bütün izinlere sahiptir; izinleri düzenlenemez.",
          [{ path: "permissions", message: "sistem yöneticisi rolü" }],
        );
      }
      if (
        input.name &&
        input.name !== before.name &&
        (await deps.t.roles.findOne({
          company_id: before.company_id,
          name: input.name,
        }))
      ) {
        throw new ConflictError(`"${input.name}" adlı bir rol zaten var.`);
      }
      const patch = {
        name: input.name ?? before.name,
        description: input.description ?? before.description,
        updated_at: ctx.now().toISOString(),
      };
      const version = await deps.t.roles.updateVersioned(
        { id: input.id },
        input.version,
        patch,
      );
      let changes: AuditChanges = auditDiff(before, { ...before, ...patch }, [
        "name",
        "description",
      ]);
      if (input.permissions) {
        const previous = (
          await deps.t.rolePermissions.find({ role_id: input.id })
        )
          .map((p) => p.permission)
          .sort();
        await deps.t.rolePermissions.delete({ role_id: input.id });
        for (const permission of input.permissions)
          await deps.t.rolePermissions.insert({
            role_id: input.id,
            permission,
          });
        changes = {
          ...changes,
          permissions: {
            before: previous,
            after: [...input.permissions].sort(),
          },
        };
      }
      ctx.audit.resource("role", input.id, changes);
      invalidateAfterCommit(deps, ctx);
      return toRoleDto(deps, { ...before, ...patch, version });
    },
  };
}
