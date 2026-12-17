import { ConflictError } from "@atlas/kernel";
import { auditDiff, type CommandHandlerRegistration } from "@atlas/sdk";
import {
  CompanyUpdatedV1,
  CreateCompany,
  UpdateCompany,
  type CompanyDto,
  type CompanyInput,
} from "../../contracts/index.ts";
import { companyNotFound } from "../../domain/errors.ts";
import { ID, InputReader, readCompany } from "../validate.ts";
import { AuthorizationError } from "@atlas/kernel";
import {
  callerIsAdmin,
  insertCompany,
  invalidateAfterCommit,
  toCompanyDto,
  type BaseDeps,
} from "../service.ts";

export function createCompanyHandler(
  deps: BaseDeps,
): CommandHandlerRegistration<CompanyInput, CompanyDto> {
  return {
    command: CreateCompany,
    access: { permission: "base.company.manage" },
    validate(input) {
      const r = new InputReader(input);
      const company = readCompany(r);
      r.done();
      return company;
    },
    async handle(input, ctx) {
      const row = await insertCompany(deps, input, ctx);
      // Oluşturan kullanıcı yeni şirkete üye olur; yetki için ona rol verilmesi gerekir.
      if (ctx.principal?.userId) {
        await deps.t.userCompanies.insert({
          user_id: ctx.principal.userId,
          company_id: row.id,
          is_default: 0,
        });
        invalidateAfterCommit(deps, ctx);
      }
      return toCompanyDto(row);
    },
  };
}

export function updateCompanyHandler(
  deps: BaseDeps,
): CommandHandlerRegistration<
  CompanyInput & { id: string; version: number },
  CompanyDto
> {
  return {
    command: UpdateCompany,
    access: { permission: "base.company.manage" },
    validate(input) {
      const r = new InputReader(input);
      const id = r.text("id", { required: true, pattern: ID }) ?? "";
      const version = r.int("version", { required: true, min: 1 }) ?? 0;
      const company = readCompany(r);
      r.done();
      return { ...company, id, version };
    },
    async handle(input, ctx) {
      if (input.id !== ctx.companyId && !(await callerIsAdmin(deps, ctx))) {
        throw new AuthorizationError(
          "Yalnızca çalıştığınız şirketin bilgilerini değiştirebilirsiniz.",
        );
      }
      const before = await deps.t.companies.findOne({ id: input.id });
      if (!before) throw companyNotFound(input.id);
      const clash = await deps.t.companies.findOne({ code: input.code });
      if (clash && clash.id !== input.id)
        throw new ConflictError(`"${input.code}" kodlu bir şirket zaten var.`);
      const patch = {
        code: input.code,
        legal_name: input.legalName,
        trade_name: input.tradeName ?? before.trade_name,
        tax_number: input.taxNumber ?? before.tax_number,
        tax_office: input.taxOffice ?? before.tax_office,
        mersis_no: input.mersisNo ?? before.mersis_no,
        address: input.address ?? before.address,
        phone: input.phone ?? before.phone,
        email: input.email ?? before.email,
        // İş kuralı 2 (yerel para ilk mali belgeden sonra değişmez) mali modüllerle birlikte uygulanacak.
        currency_code: input.currencyCode ?? before.currency_code,
        timezone: input.timezone ?? before.timezone,
        fiscal_year_start: input.fiscalYearStart ?? before.fiscal_year_start,
        updated_at: ctx.now().toISOString(),
      };
      const version = await deps.t.companies.updateVersioned(
        { id: input.id },
        input.version,
        patch,
      );
      ctx.audit.resource(
        "company",
        input.id,
        auditDiff(
          before,
          { ...before, ...patch },
          Object.keys(patch).filter((k) => k !== "updated_at"),
        ),
      );
      ctx.publish(
        CompanyUpdatedV1,
        {
          companyId: input.id,
          legalName: patch.legal_name,
          taxNumber: patch.tax_number,
        },
        { aggregateId: input.id },
      );
      invalidateAfterCommit(deps, ctx);
      return toCompanyDto({ ...before, ...patch, version });
    },
  };
}
