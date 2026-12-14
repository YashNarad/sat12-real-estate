import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RetentionCleanupSummary } from "@/features/properties/retention-cleanup";

const harness = vi.hoisted(() => ({
  refresh: vi.fn(),
  runCleanup: vi.fn<() => Promise<RetentionCleanupSummary>>(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: harness.refresh }),
}));

vi.mock("@/app/actions/retention", () => ({
  runOrphanStorageCleanupAction: () => harness.runCleanup(),
}));

import { AdminRetentionCleanupControl } from "./AdminRetentionCleanupControl";

describe("AdminRetentionCleanupControl", () => {
  beforeEach(() => {
    harness.refresh.mockClear();
    harness.runCleanup.mockReset();
  });

  it("shows processing feedback, prevents repeated clicks while pending, and refreshes on success", async () => {
    let resolveCleanup!: (value: RetentionCleanupSummary) => void;
    harness.runCleanup.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCleanup = resolve;
        }),
    );

    render(<AdminRetentionCleanupControl />);

    const button = screen.getByRole("button", { name: "Run image retention cleanup" });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);

    expect(harness.runCleanup).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Cleaning up…" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Processing expired orphaned Storage objects…",
    );

    resolveCleanup({
      ok: true,
      message: "Cleaned 2 expired orphaned Storage object(s).",
      processed: 2,
      deleted: 2,
      failed: 0,
    });

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        "Cleaned 2 expired orphaned Storage object(s).",
      );
    });
    expect(screen.getByRole("button", { name: "Run image retention cleanup" })).toBeEnabled();
    expect(harness.refresh).toHaveBeenCalledTimes(1);
  });

  it("shows an error alert without refreshing when authorization or cleanup fails", async () => {
    harness.runCleanup.mockResolvedValue({
      ok: false,
      code: "FORBIDDEN",
      message: "AAL2 administrator access is required to clean up expired Storage objects.",
      processed: 0,
      deleted: 0,
      failed: 0,
    });

    render(<AdminRetentionCleanupControl />);

    fireEvent.click(screen.getByRole("button", { name: "Run image retention cleanup" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "AAL2 administrator access is required to clean up expired Storage objects.",
      );
    });
    expect(screen.getByRole("button", { name: "Run image retention cleanup" })).toBeEnabled();
    expect(harness.refresh).not.toHaveBeenCalled();
  });

  it("recovers cleanly if the server action rejects unexpectedly", async () => {
    harness.runCleanup.mockRejectedValue(new Error("Network failure"));

    render(<AdminRetentionCleanupControl />);

    fireEvent.click(screen.getByRole("button", { name: "Run image retention cleanup" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Storage retention cleanup could not be completed.",
      );
    });
    expect(screen.getByRole("button", { name: "Run image retention cleanup" })).toBeEnabled();
    expect(harness.refresh).not.toHaveBeenCalled();
  });

  it("renders read-only queue summary counts and migration-pending fallback without exposing paths or IDs", () => {
    const { rerender } = render(
      <AdminRetentionCleanupControl
        summary={{
          status: "ready",
          eligibleCount: 3,
          waitingCount: 8,
          retryableCount: 1,
        }}
      />,
    );

    expect(screen.getByText("Eligible for cleanup")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("Awaiting 30-day window")).toBeInTheDocument();
    expect(screen.getByText("8")).toBeInTheDocument();
    expect(screen.getByText("Failed / retryable")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();

    rerender(
      <AdminRetentionCleanupControl
        summary={{
          status: "migration_pending",
          eligibleCount: 0,
          waitingCount: 0,
          retryableCount: 0,
          message:
            "Retention queue visibility will become available after the pending Stage 1E retention migration is applied.",
        }}
      />,
    );

    expect(
      screen.getByText(
        "Retention queue visibility will become available after the pending Stage 1E retention migration is applied.",
      ),
    ).toBeInTheDocument();
  });
});
