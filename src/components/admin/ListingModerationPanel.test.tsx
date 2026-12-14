import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  state: { ok: false, message: "" },
  refresh: vi.fn(),
}));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return { ...actual, useActionState: vi.fn(() => [harness.state, vi.fn(), false]) };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: harness.refresh }),
}));
vi.mock("@/app/actions/moderation", () => ({ moderateListing: vi.fn() }));

import { ListingModerationPanel } from "./ListingModerationPanel";

describe("ListingModerationPanel", () => {
  beforeEach(() => {
    harness.state = { ok: false, message: "" };
    harness.refresh.mockClear();
  });

  it("offers approve and reasoned rejection only for submitted revisions", () => {
    render(<ListingModerationPanel propertyId="20000000-0000-4000-8000-000000000001" revisionId="10000000-0000-4000-8000-000000000001" status="submitted" />);
    expect(screen.getByRole("button", { name: "Approve listing" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reject listing" })).toBeInTheDocument();
    expect(screen.getByLabelText("Rejection reason")).toBeRequired();
    expect(screen.queryByRole("button", { name: "Publish listing" })).not.toBeInTheDocument();
  });

  it("offers publication and audited badge controls for approved revisions", () => {
    render(<ListingModerationPanel propertyId="20000000-0000-4000-8000-000000000001" revisionId="10000000-0000-4000-8000-000000000001" status="approved" />);
    expect(screen.getByRole("button", { name: "Publish listing" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update badge" })).toBeInTheDocument();
    expect(screen.getByLabelText("Badge audit reason")).toBeRequired();
  });

  it("offers archiving for unarchived published listings", () => {
    render(<ListingModerationPanel propertyId="20000000-0000-4000-8000-000000000001" revisionId="10000000-0000-4000-8000-000000000001" status="published" />);
    expect(screen.getByRole("button", { name: "Archive property" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Restore property" })).not.toBeInTheDocument();
  });

  it("offers restore and status notice for archived listings", () => {
    render(<ListingModerationPanel archivedAt="2026-10-25T00:00:00Z" propertyId="20000000-0000-4000-8000-000000000001" revisionId="10000000-0000-4000-8000-000000000001" status="published" />);
    expect(screen.getByRole("status")).toHaveTextContent("Property archived");
    expect(screen.getByRole("button", { name: "Restore property" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Archive property" })).not.toBeInTheDocument();
  });

  it("refreshes the route and shows status feedback after a successful action", () => {
    harness.state = { ok: true, message: "Property restored." };
    render(<ListingModerationPanel archivedAt="2026-10-25T00:00:00Z" propertyId="20000000-0000-4000-8000-000000000001" revisionId="10000000-0000-4000-8000-000000000001" status="published" />);
    expect(harness.refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Property restored.")).toHaveAttribute("role", "status");
  });
});
