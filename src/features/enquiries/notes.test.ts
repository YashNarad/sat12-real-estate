import { describe, expect, it, vi } from "vitest";

import { AuthorizationError } from "@/features/auth/authorization";
import { getAdminEnquiryNotes, getOwnerEnquiryNotes, type EnquiryNoteRow } from "./notes";

const sampleNote: EnquiryNoteRow = {
  id: "note-1",
  enquiry_id: "enq-1",
  author_id: "owner-a",
  note: "Called buyer, scheduled site visit.",
  created_at: "2026-12-09T10:00:00Z",
  author: { full_name: "Amit Patel", role: "owner_agent" },
};

function createMockNotesClient(config: {
  data?: EnquiryNoteRow[];
  error?: { code?: string; message?: string } | null;
}) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const client = {
    from: (table: string) => {
      calls.push({ method: "from", args: [table] });
      return {
        select: (cols: string) => {
          calls.push({ method: "select", args: [cols] });
          return {
            in: (col: string, vals: string[]) => {
              calls.push({ method: "in", args: [col, vals] });
              return {
                order: async (orderCol: string, opts: { ascending: boolean }) => {
                  calls.push({ method: "order", args: [orderCol, opts] });
                  return {
                    data: config.error ? null : (config.data ?? [sampleNote]),
                    error: config.error ?? null,
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  return { client, calls };
}

vi.mock("@/features/auth/authorization", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/auth/authorization")>();
  return {
    ...actual,
    requireRole: vi.fn(async () => ({ id: "owner-a", role: "owner_agent" })),
    requireAdmin: vi.fn(async () => ({ id: "admin-1", role: "admin", aal: "aal1" })),
    requireAal2Admin: vi.fn(async () => ({ id: "admin-1", role: "admin", aal: "aal2" })),
  };
});

describe("enquiry follow-up notes retrieval", () => {
  it("groups retrieved notes by enquiry_id for authorized owner_agents", async () => {
    const { requireRole } = await import("@/features/auth/authorization");
    const { client, calls } = createMockNotesClient({});

    const result = await getOwnerEnquiryNotes(["enq-1", "enq-1"], { client });

    expect(requireRole).toHaveBeenCalledWith(["owner_agent"], { client });
    expect(calls).toContainEqual({ method: "in", args: ["enquiry_id", ["enq-1"]] });
    expect(result.unavailable).toBe(false);
    expect(result.notesByEnquiryId["enq-1"]).toHaveLength(1);
  });

  it("fails gracefully without crashing when enquiry_notes migration is not yet applied", async () => {
    const { client } = createMockNotesClient({
      error: { code: "42P01", message: 'relation "public.enquiry_notes" does not exist' },
    });

    const result = await getOwnerEnquiryNotes(["enq-1"], { client });

    expect(result).toEqual({
      notesByEnquiryId: {},
      unavailable: true,
    });
  });

  it("enforces admin authorization for admin notes retrieval", async () => {
    const { requireAdmin } = await import("@/features/auth/authorization");
    vi.mocked(requireAdmin).mockRejectedValueOnce(new AuthorizationError("ROLE_REQUIRED"));
    const { client } = createMockNotesClient({});

    await expect(getAdminEnquiryNotes(["enq-1"], { client })).rejects.toThrow(AuthorizationError);
  });
});
