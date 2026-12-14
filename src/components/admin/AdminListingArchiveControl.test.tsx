import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ListingModerationActionState } from "@/app/actions/moderation";

const harness = vi.hoisted(() => ({
  state: { ok: false, message: "" } as ListingModerationActionState,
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
vi.mock("@/app/actions/moderation", () => ({
  moderateListing: vi.fn(),
}));

import { AdminListingArchiveControl } from "./AdminListingArchiveControl";

describe("AdminListingArchiveControl", () => {
  beforeEach(() => {
    harness.state = { ok: false, message: "" };
    harness.pending = false;
    harness.refresh.mockClear();
  });

  it("renders archive controls and refreshes inventory on success", () => {
    harness.state = { ok: true, message: "Property archived." };
    render(
      <AdminListingArchiveControl
        intent="archive"
        propertyId="20000000-0000-4000-8000-000000000001"
        revisionId="10000000-0000-4000-8000-000000000001"
      />,
    );

    expect(screen.getByRole("button", { name: "Archived" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Property archived.");
    expect(harness.refresh).toHaveBeenCalledTimes(1);
  });

  it("renders restore controls and shows failure alerts without refreshing on error", () => {
    harness.state = {
      ok: false,
      code: "RETRYABLE",
      message: "Restoring archived properties requires applying the pending restore migration first.",
    };
    render(
      <AdminListingArchiveControl
        intent="restore"
        propertyId="20000000-0000-4000-8000-000000000001"
        revisionId="10000000-0000-4000-8000-000000000001"
      />,
    );

    expect(screen.getByRole("button", { name: "Restore property" })).toBeEnabled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Restoring archived properties requires applying the pending restore migration first.",
    );
    expect(harness.refresh).not.toHaveBeenCalled();
  });
});
