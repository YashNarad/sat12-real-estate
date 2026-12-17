import { describe, expect, it, vi } from "vitest";

import { createPropertyManagementService } from "./management";

const principal = { id: "10000000-0000-4000-8000-000000000001", role: "owner_agent" as const };
const draft = {
  title: "3 BHK Apartment", description: "Bright family home in central Nagpur.", listingIntent: "buy",
  propertyType: "apartment", priceInr: 8_500_000, locality: "Dharampeth", city: "Nagpur",
  state: "Maharashtra", postalCode: "440010", latitude: 21.1458, longitude: 79.0882,
  bedrooms: 3, bathrooms: 2, areaSqFt: 1450, constructionStatus: "ready_to_move",
  contactName: "Asha Deshmukh", contactPhone: "9876543210",
  reraApproved: true, reraNumber: "P50500000001", updatedAt: "2026-10-21T10:00:00.000Z",
};

function client(overrides: Record<string, unknown> = {}) {
  return {
    rpc: vi.fn(async () => ({ data: { id: "revision-1", property_id: "property-1" }, error: null })),
    updateRevision: vi.fn(async () => ({ data: { id: "revision-1" }, error: null })),
    getRevision: vi.fn(async () => ({ data: { id: "revision-1", property_id: "property-1", status: "draft", updated_at: draft.updatedAt, properties: { owner_id: principal.id, published_revision_id: null } }, error: null })),
    deleteRevision: vi.fn(async () => ({ error: null })),
    insertImage: vi.fn(async () => ({ data: { id: "image-1" }, error: null })),
    deleteImage: vi.fn(async () => ({ error: null })),
    ...overrides,
  };
}

describe("owner property management service", () => {
  it("creates drafts through the lifecycle RPC without RERA fields", async () => {
    const db = client();
    const service = createPropertyManagementService(db, principal);
    const result = await service.createDraft({
      title: draft.title,
      description: draft.description,
      listingIntent: draft.listingIntent,
      propertyType: draft.propertyType,
      priceInr: draft.priceInr,
      locality: draft.locality,
      city: draft.city,
      state: draft.state,
      postalCode: draft.postalCode,
      latitude: draft.latitude,
      longitude: draft.longitude,
      bedrooms: draft.bedrooms,
      bathrooms: draft.bathrooms,
      areaSqFt: draft.areaSqFt,
      constructionStatus: draft.constructionStatus,
      contactName: draft.contactName,
      contactPhone: draft.contactPhone,
    });
    expect(result.ok).toBe(true);
    expect(db.rpc).toHaveBeenCalledWith(
      "create_draft_listing",
      expect.objectContaining({
        p_listing: expect.objectContaining({
          listing_intent: "buy",
          contact_name: "Asha Deshmukh",
          contact_phone: "+919876543210",
        }),
      }),
    );
  });

  it("rejects stale, cross-owner, and immutable revision edits", async () => {
    for (const row of [
      { status: "draft", updated_at: "older", properties: { owner_id: principal.id } },
      { status: "draft", updated_at: draft.updatedAt, properties: { owner_id: "other" } },
      { status: "published", updated_at: draft.updatedAt, properties: { owner_id: principal.id } },
    ]) {
      const service = createPropertyManagementService(client({ getRevision: vi.fn(async () => ({ data: row, error: null })) }), principal);
      await expect(service.updateDraft("revision-1", draft)).resolves.toMatchObject({ ok: false });
    }
  });

  it("creates published edits only through create_listing_revision", async () => {
    const db = client();
    const service = createPropertyManagementService(db, principal);
    await service.createRevision("property-1");
    expect(db.rpc).toHaveBeenCalledWith("create_listing_revision", { p_property_id: "property-1" });
  });

  it("makes draft updates conditional on the verified timestamp and saves revision contact", async () => {
    const db = client();
    const result = await createPropertyManagementService(db, principal).updateDraft("revision-1", draft);
    expect(result.ok).toBe(true);
    expect(db.updateRevision).toHaveBeenCalledWith("revision-1", expect.any(Object), draft.updatedAt);
    expect(db.rpc).toHaveBeenCalledWith("upsert_revision_contact", {
      p_revision_id: "revision-1",
      p_contact_name: "Asha Deshmukh",
      p_contact_phone: "+919876543210",
    });
  });

  it("submits through the lifecycle RPC and maps RLS failures safely", async () => {
    const db = client({ rpc: vi.fn(async () => ({ data: null, error: { code: "42501" } })) });
    await expect(createPropertyManagementService(db, principal).submitListing("revision-1"))
      .resolves.toMatchObject({ ok: false, code: "FORBIDDEN" });
  });

  it("explains incomplete submission requirements without exposing database details", async () => {
    const db = client({ rpc: vi.fn(async () => ({ data: null, error: { code: "23514", message: "SAT12_LISTING_INCOMPLETE" } })) });
    await expect(createPropertyManagementService(db, principal).submitListing("revision-1"))
      .resolves.toEqual({ ok: false, code: "VALIDATION", message: "Add a description of at least 10 characters and at least one image before submitting." });
  });

  it("discards a first-time draft safely via discard_draft_revision when migrated", async () => {
    const db = client({
      rpc: vi.fn(async () => ({
        data: { outcome: "deleted", property_deleted: true, queued_images: 1 },
        error: null,
      })),
    });

    const result = await createPropertyManagementService(db, principal).deleteDraft("revision-1");

    expect(db.rpc).toHaveBeenCalledWith("discard_draft_revision", { p_revision_id: "revision-1" });
    expect(db.deleteRevision).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: true, message: "Draft deleted." });
  });

  it("preserves review history when discarding a rejected draft via discard_draft_revision", async () => {
    const db = client({
      getRevision: vi.fn(async () => ({
        data: {
          id: "revision-2",
          property_id: "property-1",
          status: "rejected",
          updated_at: draft.updatedAt,
          properties: { owner_id: principal.id, published_revision_id: "revision-1" },
        },
        error: null,
      })),
      rpc: vi.fn(async () => ({
        data: { outcome: "discarded", property_deleted: false, queued_images: 2 },
        error: null,
      })),
    });

    const result = await createPropertyManagementService(db, principal).deleteDraft("revision-2");

    expect(db.rpc).toHaveBeenCalledWith("discard_draft_revision", { p_revision_id: "revision-2" });
    expect(db.deleteRevision).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: true,
      message: "Draft discarded. Review history was preserved.",
    });
  });

  it("blocks deletion cleanly when a draft is under an active legal hold", async () => {
    const db = client({
      rpc: vi.fn(async () => ({
        data: null,
        error: { code: "42501", message: "SAT12_LEGAL_HOLD_ACTIVE" },
      })),
    });

    const result = await createPropertyManagementService(db, principal).deleteDraft("revision-1");

    expect(result).toEqual({
      ok: false,
      code: "FORBIDDEN",
      message: "This draft is under a legal hold and cannot be deleted.",
    });
    expect(db.deleteRevision).not.toHaveBeenCalled();
  });

  it("fails closed on first-time drafts when discard_draft_revision migration is not yet applied", async () => {
    const db = client({
      rpc: vi.fn(async () => ({
        data: null,
        error: { code: "PGRST202", message: "Function not found" },
      })),
    });
    const result = await createPropertyManagementService(db, principal).deleteDraft("revision-1");
    expect(result).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(db.deleteRevision).not.toHaveBeenCalled();
  });

  it("deletes a draft revision belonging to an already-published property via fallback when unmigrated", async () => {
    const db = client({
      getRevision: vi.fn(async () => ({
        data: {
          id: "revision-2",
          property_id: "property-1",
          status: "draft",
          updated_at: draft.updatedAt,
          properties: { owner_id: principal.id, published_revision_id: "revision-1" },
        },
        error: null,
      })),
      rpc: vi.fn(async () => ({
        data: null,
        error: { code: "PGRST202", message: "Function not found" },
      })),
    });

    const result = await createPropertyManagementService(db, principal).deleteDraft("revision-2");

    expect(result).toEqual({ ok: true, message: "Draft deleted." });
    expect(db.deleteRevision).toHaveBeenCalledWith("revision-2");
  });

  it("returns a clear conflict error without deleting audit history when fallback hits an approval FK", async () => {
    const db = client({
      getRevision: vi.fn(async () => ({
        data: {
          id: "revision-2",
          property_id: "property-1",
          status: "rejected",
          updated_at: draft.updatedAt,
          properties: { owner_id: principal.id, published_revision_id: "revision-1" },
        },
        error: null,
      })),
      rpc: vi.fn(async () => ({
        data: null,
        error: { code: "PGRST202", message: "Function not found" },
      })),
      deleteRevision: vi.fn(async () => ({
        error: {
          code: "23503",
          message:
            'update or delete on table "property_revisions" violates foreign key constraint "listing_approvals_revision_id_property_id_fkey" on table "listing_approvals"',
        },
      })),
    });

    const result = await createPropertyManagementService(db, principal).deleteDraft("revision-2");

    expect(result).toEqual({
      ok: false,
      code: "CONFLICT",
      message: "This draft has review or audit history and cannot be deleted.",
    });
    expect(db.deleteRevision).toHaveBeenCalledTimes(1);
  });

  it("refuses deleting a published revision so live listings stay intact", async () => {
    const db = client({
      getRevision: vi.fn(async () => ({
        data: {
          id: "revision-1",
          property_id: "property-1",
          status: "published",
          updated_at: draft.updatedAt,
          properties: { owner_id: principal.id, published_revision_id: "revision-1" },
        },
        error: null,
      })),
    });

    const result = await createPropertyManagementService(db, principal).deleteDraft("revision-1");

    expect(result).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(db.deleteRevision).not.toHaveBeenCalled();
  });

  it("blocks deleting another agent's draft revision even when supplying its ID", async () => {
    const db = client({
      getRevision: vi.fn(async () => ({
        data: {
          id: "revision-other",
          property_id: "property-other",
          status: "draft",
          updated_at: draft.updatedAt,
          properties: { owner_id: "other-agent", published_revision_id: "revision-other-pub" },
        },
        error: null,
      })),
    });

    const result = await createPropertyManagementService(db, principal).deleteDraft("revision-other");

    expect(result).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(db.deleteRevision).not.toHaveBeenCalled();
  });

  it("refuses updating or discarding an already-discarded revision", async () => {
    const db = client({
      getRevision: vi.fn(async () => ({
        data: {
          id: "revision-discarded",
          property_id: "property-1",
          status: "rejected",
          discarded_at: "2026-10-26T00:00:00Z",
          updated_at: draft.updatedAt,
          properties: { owner_id: principal.id, published_revision_id: "revision-1" },
        },
        error: null,
      })),
    });

    const service = createPropertyManagementService(db, principal);
    await expect(service.updateDraft("revision-discarded", draft)).resolves.toMatchObject({
      ok: false,
      code: "CONFLICT",
    });
    await expect(service.deleteDraft("revision-discarded")).resolves.toMatchObject({
      ok: false,
      code: "CONFLICT",
    });
    expect(db.updateRevision).not.toHaveBeenCalled();
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.deleteRevision).not.toHaveBeenCalled();
  });
});
