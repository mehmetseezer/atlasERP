import { defineEvent } from "@atlas/sdk";

/** Şirket adı, adresi veya vergi bilgisi değişti (PDF base sözleşmeleri). */
export interface CompanyUpdatedV1Payload {
  readonly companyId: string;
  readonly legalName: string;
  readonly taxNumber: string;
}

export const CompanyUpdatedV1 = defineEvent<CompanyUpdatedV1Payload>(
  "base.company-updated.v1",
);

export function parseCompanyUpdatedV1(
  payload: unknown,
): CompanyUpdatedV1Payload {
  const v = payload as Partial<CompanyUpdatedV1Payload> | null;
  if (typeof v?.companyId !== "string" || v.companyId === "")
    throw new Error("companyId boş olmayan metin olmalı");
  if (typeof v.legalName !== "string")
    throw new Error("legalName metin olmalı");
  if (typeof v.taxNumber !== "string")
    throw new Error("taxNumber metin olmalı");
  return {
    companyId: v.companyId,
    legalName: v.legalName,
    taxNumber: v.taxNumber,
  };
}
