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
  setEnquirySpamAction: vi.fn(),
}));

import { AdminEnquirySpamControl } from "./AdminEnquirySpamControl";

describe("AdminEnquirySpamControl", () => {
  beforeEach(() => {
    harness.state = { ok: false, code: "VALIDATION", message: "" };
    harness.pending = false;
    harness.refresh.mockClear();
  });

  it("renders spam marking button and refreshes on success", () => {
    harness.state = { ok: true, code: "SUCCESS", message: "Enquiry marked as spam." };
    render(
      <AdminEnquirySpamControl
        enquiryId="22222222-2222-4222-8222-222222222222"
        isSpam={false}
      />,
    );

    expect(screen.getByRole("button", { name: "Mark as spam" })).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent("Enquiry marked as spam.");
    expect(harness.refresh).toHaveBeenCalledTimes(1);
  });

  it("renders unmark spam button and shows error alerts without refreshing on failure", () => {
    harness.state = {
      ok: false,
      code: "FORBIDDEN",
      message: "AAL2 administrator access is required to moderate spam enquiries.",
    };
    render(
      <AdminEnquirySpamControl
        enquiryId="22222222-2222-4222-8222-222222222222"
        isSpam
      />,
    );

    expect(screen.getByRole("button", { name: "Unmark spam" })).toBeEnabled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "AAL2 administrator access is required to moderate spam enquiries.",
    );
    expect(harness.refresh).not.toHaveBeenCalled();
  });
});
