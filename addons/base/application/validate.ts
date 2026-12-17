import { ValidationError } from "@atlas/kernel";
import type { CompanyInput } from "../contracts/index.ts";
import { taxNumberIssue } from "../domain/tax-number.ts";

type Issue = { path: string; message: string };

/** Girdi okuyucu: hataları toplar, sonda tek ValidationError fırlatır. */
export class InputReader {
  readonly issues: Issue[] = [];
  readonly #value: Record<string, unknown>;

  constructor(input: unknown) {
    this.#value =
      input && typeof input === "object"
        ? (input as Record<string, unknown>)
        : {};
  }

  text(
    path: string,
    options: {
      required?: boolean;
      max?: number;
      pattern?: RegExp;
      patternMessage?: string;
    } = {},
  ): string | undefined {
    const raw = this.#value[path];
    if (raw === undefined || raw === null || raw === "") {
      if (options.required) this.issues.push({ path, message: "zorunlu" });
      return raw === "" ? "" : undefined;
    }
    if (typeof raw !== "string") {
      this.issues.push({ path, message: "metin olmalı" });
      return undefined;
    }
    const value = raw.trim();
    if (options.required && value === "")
      this.issues.push({ path, message: "zorunlu" });
    if (value.length > (options.max ?? 200))
      this.issues.push({
        path,
        message: `en çok ${options.max ?? 200} karakter olabilir`,
      });
    if (options.pattern && value !== "" && !options.pattern.test(value))
      this.issues.push({
        path,
        message: options.patternMessage ?? "biçimi geçersiz",
      });
    return value;
  }

  int(
    path: string,
    options: { required?: boolean; min?: number; max?: number } = {},
  ): number | undefined {
    const raw = this.#value[path];
    if (raw === undefined || raw === null || raw === "") {
      if (options.required) this.issues.push({ path, message: "zorunlu" });
      return undefined;
    }
    const n = typeof raw === "string" ? Number(raw) : raw;
    if (typeof n !== "number" || !Number.isInteger(n)) {
      this.issues.push({ path, message: "tam sayı olmalı" });
      return undefined;
    }
    if (
      (options.min !== undefined && n < options.min) ||
      (options.max !== undefined && n > options.max)
    ) {
      this.issues.push({
        path,
        message: `${options.min ?? "-∞"} ile ${options.max ?? "∞"} arasında olmalı`,
      });
    }
    return n;
  }

  bool(path: string): boolean | undefined {
    const raw = this.#value[path];
    if (raw === undefined || raw === null || raw === "") return undefined;
    if (typeof raw === "boolean") return raw;
    if (raw === "true" || raw === "1" || raw === "on") return true;
    if (raw === "false" || raw === "0") return false;
    this.issues.push({ path, message: "evet/hayır olmalı" });
    return undefined;
  }

  list(
    path: string,
    options: { pattern?: RegExp; max?: number } = {},
  ): string[] {
    const raw = this.#value[path];
    if (raw === undefined || raw === null) return [];
    const items = Array.isArray(raw) ? raw : [raw];
    const out: string[] = [];
    for (const [i, item] of items.entries()) {
      if (
        typeof item !== "string" ||
        (options.pattern && !options.pattern.test(item))
      ) {
        this.issues.push({ path: `${path}[${i}]`, message: "geçersiz değer" });
        continue;
      }
      if (!out.includes(item)) out.push(item);
    }
    if (out.length > (options.max ?? 500))
      this.issues.push({ path, message: "çok fazla değer" });
    return out;
  }

  /** İç içe nesne için okuyucu; hataları `absorb` ile üst okuyucuya taşınır. */
  nested(path: string): InputReader {
    return new InputReader(this.#value[path]);
  }

  absorb(path: string, child: InputReader): void {
    for (const issue of child.issues)
      this.issues.push({ ...issue, path: `${path}.${issue.path}` });
  }

  done(): void {
    if (this.issues.length > 0)
      throw new ValidationError("Geçersiz girdi", this.issues);
  }
}

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PERMISSION =
  /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_-]*\.[a-z][a-z0-9_-]*$/;
export const ID = /^[0-9A-Za-z_-]{1,64}$/;

export function readCompany(r: InputReader): CompanyInput {
  const taxNumber = r.text("taxNumber", { max: 11 }) ?? "";
  const taxIssue = taxNumberIssue(taxNumber);
  if (taxIssue) r.issues.push({ path: "taxNumber", message: taxIssue });
  const optional = <K extends keyof CompanyInput>(
    key: K,
    value: CompanyInput[K] | undefined,
  ) => (value === undefined ? {} : ({ [key]: value } as Pick<CompanyInput, K>));
  return {
    code:
      r.text("code", {
        required: true,
        max: 20,
        pattern: /^[A-Z0-9_-]+$/,
        patternMessage: "büyük harf, rakam, - ve _",
      }) ?? "",
    legalName: r.text("legalName", { required: true, max: 250 }) ?? "",
    ...optional("tradeName", r.text("tradeName", { max: 120 })),
    taxNumber,
    ...optional("taxOffice", r.text("taxOffice", { max: 120 })),
    ...optional(
      "mersisNo",
      r.text("mersisNo", {
        max: 16,
        pattern: /^\d{16}$/,
        patternMessage: "16 haneli olmalı",
      }),
    ),
    ...optional("address", r.text("address", { max: 500 })),
    ...optional("phone", r.text("phone", { max: 30 })),
    ...optional(
      "email",
      r.text("email", {
        max: 254,
        pattern: EMAIL,
        patternMessage: "geçerli bir e-posta değil",
      }),
    ),
    ...optional(
      "currencyCode",
      r.text("currencyCode", {
        max: 3,
        pattern: /^[A-Z]{3}$/,
        patternMessage: "ISO 4217 kodu olmalı",
      }),
    ),
    ...optional("timezone", r.text("timezone", { max: 64 })),
    ...optional(
      "fiscalYearStart",
      r.int("fiscalYearStart", { min: 1, max: 12 }),
    ),
  };
}
