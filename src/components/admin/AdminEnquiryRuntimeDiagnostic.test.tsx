import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    useActionState: vi.fn((_action: unknown, initialState: unknown) => [
      initialState,
      vi.fn(),
      false,
    ]),
  };
});

vi.mock("@/app/actions/enquiries", () => ({
  runEnquiryRuntimeDiagnosticAction: vi.fn(),
}));

import { useActionState } from "react";
import { AdminEnquiryRuntimeDiagnostic } from "./AdminEnquiryRuntimeDiagnostic";

describe("AdminEnquiryRuntimeDiagnostic", () => {
  it("renders diagnostic button without results in idle state", () => {
    render(<AdminEnquiryRuntimeDiagnostic />);
    expect(screen.getByRole("button", { name: "Run runtime diagnostic" })).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("renders sanitized PASS statuses when diagnostic succeeds", () => {
    vi.mocked(useActionState).mockReturnValueOnce([
      {
        ok: true,
        code: "OK",
        gates: "OFF",
        hmac: "PASS",
        upstash: "PASS",
        message: "Application gate is OFF, HMAC key is valid (32-byte Base64), and Upstash PING returned PONG.",
      },
      vi.fn(),
      false,
    ]);

    render(<AdminEnquiryRuntimeDiagnostic />);
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("OFF");
    expect(status.textContent).toContain("PASS");
  });
});
