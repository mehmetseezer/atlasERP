import {
  respond,
  type HttpRequestContext,
  type HttpResponse,
} from "@atlas/sdk";
import {
  CreateCompany,
  GetCompany,
  ListCompanies,
  UpdateCompany,
  type CompanyDto,
  type CompanyInput,
} from "../../../contracts/index.ts";
import { formFailure, str, type FormFailure } from "../form-errors.ts";

const FIELDS = [
  "code",
  "legalName",
  "tradeName",
  "taxNumber",
  "taxOffice",
  "mersisNo",
  "address",
  "phone",
  "email",
  "currencyCode",
] as const;

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const companies = await ctx.queries.ask(ListCompanies, {
    includeInactive: true,
  });
  return respond.view("base::companies/index", {
    companies,
    canManage: await ctx.can("base.company.manage"),
    links: {
      create: ctx.url("companies.new"),
      show: (id: string) => ctx.url("companies.show", { id }),
    },
  });
}

function values(ctx: HttpRequestContext): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of FIELDS) out[f] = str(ctx.body[f]);
  out.fiscalYearStart = str(ctx.body.fiscalYearStart) || "1";
  return out;
}

function toInput(v: Record<string, string>): CompanyInput {
  const input: Record<string, unknown> = {
    code: v.code,
    legalName: v.legalName,
  };
  for (const f of FIELDS.slice(2)) input[f] = v[f];
  input.fiscalYearStart = Number(v.fiscalYearStart);
  return input as unknown as CompanyInput;
}

function form(
  ctx: HttpRequestContext,
  data: { company?: CompanyDto; values: Record<string, unknown> },
  extra: { failure?: FormFailure; saved?: string; canManage: boolean },
  status?: number,
) {
  const action = data.company
    ? ctx.url("companies.update", { id: data.company.id })
    : ctx.url("companies.store");
  return respond.view(
    "base::companies/form",
    { ...data, ...extra, links: { index: ctx.url("companies.index"), action } },
    status,
  );
}

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  return form(
    ctx,
    { values: { currencyCode: "TRY", fiscalYearStart: "1" } },
    { canManage: true },
  );
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = values(ctx);
  try {
    const company = await ctx.commands.dispatch(CreateCompany, toInput(v));
    return respond.redirect(
      `${ctx.url("companies.show", { id: company.id })}?saved=1`,
    );
  } catch (error) {
    return form(
      ctx,
      { values: v },
      { failure: formFailure(error), canManage: true },
      422,
    );
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const company = await ctx.queries.ask(GetCompany, { id: ctx.params.id! });
  return form(
    ctx,
    {
      company,
      values: { ...company, fiscalYearStart: String(company.fiscalYearStart) },
    },
    {
      canManage: await ctx.can("base.company.manage"),
      ...(ctx.query.saved === "1" ? { saved: "Şirket kaydedildi." } : {}),
    },
  );
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!;
  const v = values(ctx);
  try {
    await ctx.commands.dispatch(UpdateCompany, {
      ...toInput(v),
      id,
      version: Number(ctx.body.version),
    });
    return respond.redirect(`${ctx.url("companies.show", { id })}?saved=1`);
  } catch (error) {
    const company = await ctx.queries.ask(GetCompany, { id });
    return form(
      ctx,
      { company, values: v },
      { failure: formFailure(error), canManage: true },
      422,
    );
  }
}
