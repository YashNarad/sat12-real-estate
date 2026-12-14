import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PermanentDeleteActionState } from "@/app/actions/moderation";

const harness = vi.hoisted(() => ({
  refresh: vi.fn(),
  remove: vi.fn<() => Promise<PermanentDeleteActionState>>(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: harness.refresh }),
}));

vi.mock("@/app/actions/moderation", () => ({
  permanentlyDeletePropertyAction: () => harness.remove(),
}));

import { AdminPermanentDeleteControl } from "./AdminPermanentDeleteControl";

const PROPERTY_ID = "20000000-0000-4000-8000-000000000001";

describe("AdminPermanentDeleteControl", () => {
  beforeEach(() => {
    harness.refresh.mockClear();
    harness.remove.mockReset();
  });

  it("requires explicit property-identifying confirmation and audit reason before calling the server action", () => {
    render(
      <AdminPermanentDeleteControl
        propertyId={PROPERTY_ID}
        propertyTitle="Civil Lines Villa"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Permanently remove property" }));

    expect(screen.getByText(/Permanent removal — Civil Lines Villa/i)).toBeInTheDocument();
    expect(screen.getByText(/retained in restricted form/i)).toBeInTheDocument();
    expect(screen.getByText(PROPERTY_ID)).toBeInTheDocument();

    const form = screen.getByRole("button", { name: "Confirm permanent removal" }).closest("form")!;
    fireEvent.submit(form);

    expect(screen.getByRole("alert")).toHaveTextContent("Confirm permanent removal before proceeding.");
    expect(harness.remove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(screen.getByLabelText("Deletion audit reason"), {
      target: { value: "No" },
    });
    fireEvent.submit(form);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Provide a deletion reason (at least 3 characters).",
    );
    expect(harness.remove).not.toHaveBeenCalled();
  });

  it("prevents duplicate submissions while pending and refreshes on success", async () => {
    let resolveDelete!: (value: PermanentDeleteActionState) => void;
    harness.remove.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDelete = resolve;
        }),
    );

    render(
      <AdminPermanentDeleteControl
        propertyId={PROPERTY_ID}
        propertyTitle="Civil Lines Villa"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Permanently remove property" }));
    fireEvent.change(screen.getByLabelText("Deletion audit reason"), {
      target: { value: "Duplicate test listing approved for removal." },
    });
    fireEvent.click(screen.getByRole("checkbox"));

    const form = screen.getByRole("button", { name: "Confirm permanent removal" }).closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(harness.remove).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Removing permanently…" })).toBeDisabled();

    resolveDelete({
      ok: true,
      outcome: "tombstoned",
      message:
        "Property permanently removed from public inventory. Retained enquiry and audit records remain restricted.",
    });

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        "Property permanently removed from public inventory.",
      );
    });
    expect(harness.refresh).toHaveBeenCalledTimes(1);
  });

  it("shows error alerts and allows retry without refreshing on legal hold or failure", async () => {
    harness.remove.mockResolvedValue({
      ok: false,
      code: "FORBIDDEN",
      message: "This property has an active legal hold and cannot be permanently removed.",
    });

    render(
      <AdminPermanentDeleteControl
        propertyId={PROPERTY_ID}
        propertyTitle="Civil Lines Villa"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Permanently remove property" }));
    fireEvent.change(screen.getByLabelText("Deletion audit reason"), {
      target: { value: "Compliance check" },
    });
    fireEvent.click(screen.getByRole("checkbox"));

    const form = screen.getByRole("button", { name: "Confirm permanent removal" }).closest("form")!;
    fireEvent.submit(form);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "This property has an active legal hold and cannot be permanently removed.",
      );
    });
    expect(screen.getByRole("button", { name: "Confirm permanent removal" })).toBeEnabled();
    expect(harness.refresh).not.toHaveBeenCalled();
  });
});
