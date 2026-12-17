import { describe, expect, it } from "vitest";
import {
  buildContactLinks,
  formatIndianMobileDisplay,
  isValidIndianMobileE164,
  normalizeIndianMobile,
} from "./contact";

describe("Indian mobile contact helpers", () => {
  it.each([
    ["9876543210", "+919876543210"],
    ["+919876543210", "+919876543210"],
    ["91 9876543210", "+919876543210"],
    ["98765 43210", "+919876543210"],
    ["+91 60000-12345", "+916000012345"],
  ])("normalizes %s to E.164 %s", (input, expected) => {
    expect(normalizeIndianMobile(input)).toBe(expected);
  });

  it.each([
    "",
    "   ",
    "5876543210",
    "+915876543210",
    "91 4876543210",
    "987654321",
    "98765432101",
    "+449876543210",
    "abc",
    null,
  ])("rejects invalid Indian mobile %s", (input) => {
    expect(normalizeIndianMobile(input)).toBeNull();
  });

  it("formats E.164 numbers and builds safe Call / WhatsApp links", () => {
    expect(isValidIndianMobileE164("+919876543210")).toBe(true);
    expect(isValidIndianMobileE164("9876543210")).toBe(false);
    expect(formatIndianMobileDisplay("+919876543210")).toBe("+91 98765 43210");
    expect(buildContactLinks("+919876543210")).toEqual({
      telHref: "tel:%2B919876543210",
      whatsappHref: "https://wa.me/919876543210",
    });
    expect(buildContactLinks("invalid")).toBeNull();
  });
});
