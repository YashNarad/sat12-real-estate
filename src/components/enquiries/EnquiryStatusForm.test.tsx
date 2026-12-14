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
  updateEnquiryStatusAction: vi.fn(),
}));

import { EnquiryStatusForm } from "./EnquiryStatusForm";

describe("EnquiryStatusForm", () => {
  beforeEach(() => {
    harness.state = { ok: false, code: "VALIDATION", message: "" };
    harness.pending = false;
    harness.refresh.mockClear();
  });

  it("refreshes the router and shows status feedback after a successful update", () => {
    harness.state = { ok: true, code: "SUCCESS", message: "Enquiry status updated." };
    render(
      <EnquiryStatusForm
        enquiryId="22222222-2222-4222-8222-222222222222"
        status="contacted"
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent("Enquiry status updated.");
    expect(harness.refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Update status" })).toBeEnabled();
  });

  it("shows an error alert without refreshing when status update fails", () => {
    harness.state = {
      ok: false,
      code: "FORBIDDEN",
      message: "You cannot update this enquiry.",
    };
    render(
      <EnquiryStatusForm
        enquiryId="22222222-2222-4222-8222-222222222222"
        status="new"
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("You cannot update this enquiry.");
    expect(harness.refresh).not.toHaveBeenCalled();
  });

  it("disables the select and submit button while pending to prevent duplicate submissions", () => {
    harness.pending = true;
    render(
      <EnquiryStatusForm
        enquiryId="22222222-2222-4222-8222-222222222222"
        status="new"
      />,
    );

    expect(screen.getByLabelText("Lead status")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Updating…" })).toBeDisabled();
  });
});
