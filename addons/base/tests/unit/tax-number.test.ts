import { describe, expect, it } from "vitest";
import {
  isValidTckn,
  isValidVkn,
  taxNumberIssue,
} from "../../domain/tax-number.ts";

describe("VKN / TCKN doğrulaması (iş kuralı 3)", () => {
  it("geçerli ve geçersiz VKN", () => {
    expect(isValidVkn("1234567890")).toBe(true);
    expect(isValidVkn("1234567891")).toBe(false);
    expect(isValidVkn("123456789")).toBe(false);
    expect(isValidVkn("12345678ab")).toBe(false);
  });

  it("geçerli ve geçersiz TCKN", () => {
    expect(isValidTckn("10000000146")).toBe(true);
    expect(isValidTckn("10000000147")).toBe(false);
    expect(isValidTckn("00000000146")).toBe(false);
  });

  it("uzunluğa göre doğru kuralı seçer, boş değere izin verir", () => {
    expect(taxNumberIssue("")).toBeUndefined();
    expect(taxNumberIssue("1234567890")).toBeUndefined();
    expect(taxNumberIssue("1234567891")).toBe("geçerli bir VKN değil");
    expect(taxNumberIssue("10000000147")).toBe("geçerli bir TCKN değil");
    expect(taxNumberIssue("123")).toBe(
      "10 haneli VKN ya da 11 haneli TCKN olmalı",
    );
  });
});
