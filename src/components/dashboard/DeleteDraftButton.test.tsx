import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionState } from "@/types/managed-property";

const { refresh } = vi.hoisted(() => ({
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

import { DeleteDraftButton } from "./DeleteDraftButton";

describe("DeleteDraftButton", () => {
  beforeEach(() => {
    refresh.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does nothing when the user cancels the confirmation dialog", () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const action = vi.fn(async () => ({ ok: true as const, message: "Draft deleted." }));

    render(<DeleteDraftButton action={action} revisionId="rev-2" />);
    const button = screen.getByRole("button", { name: "Delete this draft revision" });

    fireEvent.click(button);

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(action).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(button).toBeEnabled();
    expect(button).toHaveTextContent("Delete draft");
  });

  it("supports a custom confirmation prompt for first-time drafts", () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const action = vi.fn(async () => ({ ok: true as const, message: "Draft deleted." }));

    render(
      <DeleteDraftButton
        action={action}
        confirmMessage="Discard this first draft?"
        revisionId="rev-1"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete this draft revision" }));

    expect(confirmSpy).toHaveBeenCalledWith("Discard this first draft?");
    expect(action).not.toHaveBeenCalled();
  });

  it("submits deletion once confirmed, shows a success status, and refreshes the listing view", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    let resolveAction!: (value: ActionState) => void;
    const action = vi.fn(
      () =>
        new Promise<ActionState>((resolve) => {
          resolveAction = resolve;
        }),
    );

    render(<DeleteDraftButton action={action} revisionId="rev-2" />);
    const button = screen.getByRole("button", { name: "Delete this draft revision" });

    fireEvent.click(button);

    expect(action).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(button).toBeDisabled();
      expect(button).toHaveTextContent("Deleting…");
    });

    await act(async () => {
      resolveAction({ ok: true, message: "Draft deleted." });
    });

    await waitFor(() => {
      expect(button).toBeDisabled();
      expect(button).toHaveTextContent("Deleted");
      expect(screen.getByRole("status")).toHaveTextContent("Draft deleted.");
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("shows a clear alert message and re-enables the button when deletion fails", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const action = vi.fn(async () => ({
      ok: false as const,
      code: "CONFLICT" as const,
      message: "This draft has review or audit history and cannot be deleted.",
    }));

    render(<DeleteDraftButton action={action} revisionId="rev-2" />);
    const button = screen.getByRole("button", { name: "Delete this draft revision" });

    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "This draft has review or audit history and cannot be deleted.",
      );
    });
    expect(refresh).not.toHaveBeenCalled();
    expect(button).toBeEnabled();
    expect(button).toHaveTextContent("Delete draft");
  });

  it("recovers cleanly and shows an error when the action rejects", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const action = vi.fn(async () => {
      throw new Error("Network failure");
    });

    render(<DeleteDraftButton action={action} revisionId="rev-2" />);
    const button = screen.getByRole("button", { name: "Delete this draft revision" });

    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "We could not delete the draft right now. Please try again.",
      );
    });
    expect(refresh).not.toHaveBeenCalled();
    expect(button).toBeEnabled();
  });

  it("prevents repeated clicks while deletion is pending and after it succeeds", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    let resolveAction!: (value: ActionState) => void;
    const action = vi.fn(
      () =>
        new Promise<ActionState>((resolve) => {
          resolveAction = resolve;
        }),
    );

    render(<DeleteDraftButton action={action} revisionId="rev-2" />);
    const button = screen.getByRole("button", { name: "Delete this draft revision" });

    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveAction({ ok: true, message: "Draft deleted." });
    });

    await waitFor(() => {
      expect(button).toHaveTextContent("Deleted");
    });

    fireEvent.click(button);
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
