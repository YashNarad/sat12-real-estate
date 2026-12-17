import { describe, expect, it } from "vitest";

import { imageInputSchema, propertyDraftFromFormData, propertyDraftSchema } from "./schemas";

const valid = {
  title: "  3 BHK Apartment  ", description: "  Bright family home in central Nagpur.  ",
  listingIntent: "buy", propertyType: "apartment", priceInr: 8_500_000,
  locality: "  Dharampeth  ", city: "Nagpur", state: "Maharashtra", postalCode: "440010",
  latitude: 21.1458, longitude: 79.0882, bedrooms: 3, bathrooms: 2,
  areaSqFt: 1450, constructionStatus: "ready_to_move",
  contactName: "  Asha Deshmukh  ",
  contactPhone: "98765 43210",
  updatedAt: "2026-10-21T10:00:00.000Z",
};

describe("property draft validation", () => {
  it("normalizes owner-editable fields and Indian mobile number", () => {
    const parsed = propertyDraftSchema.parse(valid);
    expect(parsed).toMatchObject({
      title: "3 BHK Apartment",
      locality: "Dharampeth",
      contactName: "Asha Deshmukh",
      contactPhone: "+919876543210",
    });
  });

  it("parses FormData drafts without RERA fields and validates contact info", () => {
    const formData = new FormData();
    formData.set("title", "3 BHK Apartment");
    formData.set("description", "Bright family home in central Nagpur.");
    formData.set("listingIntent", "buy");
    formData.set("propertyType", "apartment");
    formData.set("priceInr", "8500000");
    formData.set("locality", "Dharampeth");
    formData.set("postalCode", "440010");
    formData.set("latitude", "21.1458");
    formData.set("longitude", "79.0882");
    formData.set("bedrooms", "3");
    formData.set("bathrooms", "2");
    formData.set("areaSqFt", "1450");
    formData.set("constructionStatus", "ready_to_move");
    formData.set("contactName", "Asha Deshmukh");
    formData.set("contactPhone", "91 9876543210");

    const parsed = propertyDraftFromFormData(formData);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.contactPhone).toBe("+919876543210");
    }
  });

  it("accepts Supabase timestamps with an explicit UTC offset", () => {
    expect(propertyDraftSchema.safeParse({ ...valid, updatedAt: "2026-10-25T10:30:00+00:00" }).success).toBe(true);
  });

  it.each([
    [{ priceInr: 0 }, "priceInr"], [{ areaSqFt: -1 }, "areaSqFt"],
    [{ latitude: 19 }, "latitude"], [{ longitude: 82 }, "longitude"],
    [{ propertyType: "plot", bedrooms: 1 }, "bedrooms"],
    [{ contactName: "A" }, "contactName"],
    [{ contactPhone: "5876543210" }, "contactPhone"],
    [{ contactPhone: "12345" }, "contactPhone"],
  ])("rejects invalid listing input", (change, field) => {
    const result = propertyDraftSchema.safeParse({ ...valid, ...change });
    expect(result.success).toBe(false);
    if (!result.success) expect((result.error.flatten().fieldErrors as Record<string, string[] | undefined>)[field]).toBeDefined();
  });

  it.each([
    [{ title: "Tiny".slice(0, 4) }, "title", "at least 5"],
    [{ description: "Too short" }, "description", "at least 10"],
    [{ priceInr: 0 }, "priceInr", "greater than zero"],
    [{ areaSqFt: 0 }, "areaSqFt", "greater than zero"],
    [{ postalCode: "123456" }, "postalCode", "Nagpur PIN"],
  ])("returns a useful message for %s", (change, field, message) => {
    const result = propertyDraftSchema.safeParse({ ...valid, ...change });
    expect(result.success).toBe(false);
    if (!result.success) expect((result.error.flatten().fieldErrors as Record<string, string[] | undefined>)[field]?.[0]).toContain(message);
  });
});

describe("image input validation", () => {
  it("accepts a safe image and trims alt text", () => {
    expect(imageInputSchema.parse({ name: "home.webp", type: "image/webp", size: 1000, altText: "  Living room  ", position: 0 }))
      .toMatchObject({ altText: "Living room" });
  });

  it.each([
    [{ name: "../home.webp" }, "name"], [{ type: "image/gif" }, "type"],
    [{ size: 5 * 1024 * 1024 + 1 }, "size"], [{ altText: "" }, "altText"],
    [{ position: 12 }, "position"],
  ])("rejects unsafe image metadata", (change, field) => {
    const result = imageInputSchema.safeParse({ name: "home.webp", type: "image/webp", size: 1000, altText: "Home", position: 0, ...change });
    expect(result.success).toBe(false);
    if (!result.success) expect((result.error.flatten().fieldErrors as Record<string, string[] | undefined>)[field]).toBeDefined();
  });
});
