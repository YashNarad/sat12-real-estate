import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EnquiryResult } from "@/features/enquiries/service";

const harness = vi.hoisted(() => ({
  state: { ok: false, code: "VALIDATION", message: "" } as EnquiryResult,
  pending: false,
  refresh: vi.fn(),
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useActionState: vi.fn(() => [harness.state, vi.fn(), harness.pending]),
  };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: harness.refresh }),
}));
vi.mock("@/app/actions/enquiries", () => ({
  addEnquiryNoteAction: vi.fn(),
}));

import { EnquiryNotesForm } from "./EnquiryNotesForm";

describe("EnquiryNotesForm", () => {
  beforeEach(() => {
    harness.state = { ok: false, code: "VALIDATION", message: "" };
    harness.pending = false;
    harness.refresh.mockClear();
  });

  it("renders existing internal notes and refreshes on successful save", () => {
    harness.state = { ok: true, code: "SUCCESS", message: "Follow-up note saved." };
    render(
      <EnquiryNotesForm
        enquiryId="22222222-2222-4222-8222-222222222222"
        notes={[
          {
            id: "note-1",
            enquiry_id: "22222222-2222-4222-8222-222222222222",
            author_id: "owner-a",
            note: "Buyer requested floor plan PDF.",
            created_at: "2026-12-09T10:00:00Z",
            author: { full_name: "Amit Patel", role: "owner_agent" },
          },
        ]}
      />,
    );

    expect(screen.getByText("Buyer requested floor plan PDF.")).toBeInTheDocument();
    expect(screen.getByText("Amit Patel")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Follow-up note saved.");
    expect(harness.refresh).toHaveBeenCalledTimes(1);
  });

  it("shows accessible error feedback without refreshing on failure", () => {
    harness.state = {
      ok: false,
      code: "VALIDATION",
      message: "Check the highlighted fields.",
      fieldErrors: { note: ["Follow-up note must be at least 2 characters."] },
    };
    render(
      <EnquiryNotesForm
        enquiryId="22222222-2222-4222-8222-222222222222"
        notes={[]}
      />,
    );

    expect(screen.getByLabelText("Add internal follow-up note")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("Check the highlighted fields.");
    expect(harness.refresh).not.toHaveBeenCalled();
  });

  it("disables the textarea and save button while pending", () => {
    harness.pending = true;
    render(
      <EnquiryNotesForm
        enquiryId="22222222-2222-4222-8222-222222222222"
        notes={[]}
      />,
    );

    expect(screen.getByLabelText("Add internal follow-up note")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Saving note…" })).toBeDisabled();
  });
});
