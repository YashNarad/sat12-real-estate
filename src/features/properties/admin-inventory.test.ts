import { describe, expect, it } from "vitest";

import {
  buildAdminInventory,
  parseAdminInventoryFilter,
  type AdminInventoryPropertyRow,
} from "./admin-inventory";

function makePropertyWithLiveAndDraft(): AdminInventoryPropertyRow {
  return {
    id: "prop-1",
    owner_id: "owner-12345678",
    slug: "civil-lines-home",
    archived_at: null,
    published_revision_id: "rev-1",
    updated_at: "2026-10-25T10:00:00Z",
    owner: { id: "owner-12345678", full_name: "Priya Sharma", agency_name: "Vidarbha Realty" },
    property_revisions: [
      {
        id: "rev-1",
        title: "Civil Lines Live Listing",
        locality: "Civil Lines",
        city: "Nagpur",
        price_inr: 9000000,
        property_type: "apartment",
        listing_intent: "buy",
        status: "published",
        revision_number: 1,
        updated_at: "2026-10-24T10:00:00Z",
      },
      {
        id: "rev-2",
        title: "Civil Lines Price Update Draft",
        locality: "Civil Lines",
        city: "Nagpur",
        price_inr: 9500000,
        property_type: "apartment",
        listing_intent: "buy",
        status: "draft",
        revision_number: 2,
        updated_at: "2026-10-25T10:00:00Z",
      },
    ],
  };
}

describe("admin property inventory helper", () => {
  it("parses supported filters safely and falls back to all for unknown values", () => {
    expect(parseAdminInventoryFilter(undefined)).toBe("all");
    expect(parseAdminInventoryFilter("published")).toBe("published");
    expect(parseAdminInventoryFilter("archived")).toBe("archived");
    expect(parseAdminInventoryFilter("bogus")).toBe("all");
  });

  it("targets the live published revision on published filter and latest draft on draft/all filter", () => {
    const rows = [makePropertyWithLiveAndDraft()];

    const publishedView = buildAdminInventory(rows, "published");
    expect(publishedView.counts).toEqual({
      all: 1,
      published: 1,
      submitted: 0,
      approved: 0,
      draft: 1,
      rejected: 0,
      archived: 0,
    });
    expect(publishedView.items[0].targetRevision?.id).toBe("rev-1");

    const draftView = buildAdminInventory(rows, "draft");
    expect(draftView.items[0].targetRevision?.id).toBe("rev-2");
    expect(draftView.items[0].publishedRevision?.id).toBe("rev-1");
  });

  it("ignores discarded revisions when computing inventory status and skips discarded-only unpublished properties", () => {
    const liveWithDiscardedDraft = makePropertyWithLiveAndDraft();
    (liveWithDiscardedDraft.property_revisions as Array<{ discarded_at?: string | null }>)[1].discarded_at =
      "2026-10-26T00:00:00Z";

    const discardedOnlyFirstDraft: AdminInventoryPropertyRow = {
      id: "prop-discarded",
      owner_id: "owner-99",
      slug: "discarded-first-draft",
      archived_at: null,
      published_revision_id: null,
      updated_at: "2026-10-26T00:00:00Z",
      owner: { id: "owner-99", full_name: "Agent", agency_name: null },
      property_revisions: [
        {
          id: "rev-discarded",
          title: "Discarded First Draft",
          locality: "Sadar",
          city: "Nagpur",
          price_inr: 5000000,
          property_type: "plot",
          listing_intent: "buy",
          status: "rejected",
          revision_number: 1,
          discarded_at: "2026-10-26T00:00:00Z",
          updated_at: "2026-10-26T00:00:00Z",
        },
      ],
    };

    const result = buildAdminInventory([liveWithDiscardedDraft, discardedOnlyFirstDraft], "all");
    expect(result.counts).toEqual({
      all: 1,
      published: 1,
      submitted: 0,
      approved: 0,
      draft: 0,
      rejected: 0,
      archived: 0,
    });
    expect(result.items).toHaveLength(1);
    expect(result.items[0].displayStatus).toBe("published");
    expect(result.items[0].targetRevision?.id).toBe("rev-1");
  });
});
