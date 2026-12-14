import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuthorizationError } from "@/features/auth/authorization";

const harness = vi.hoisted(() => ({
  authError: null as Error | null,
}));

vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/actions/retention", () => ({ runOrphanStorageCleanupAction: vi.fn() }));
vi.mock("@/features/properties/retention-cleanup", () => ({
  getRetentionQueueSummary: vi.fn(async () => ({
    status: "ready",
    eligibleCount: 2,
    waitingCount: 5,
    retryableCount: 0,
  })),
}));
vi.mock("@/features/auth/authorization", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/auth/authorization")>();
  return {
    ...actual,
    requireAdmin: vi.fn(async () => {
      if (harness.authError) throw harness.authError;
      return { role: "admin", aal: "aal1" };
    }),
    requireAal2Admin: vi.fn(async () => {
      if (harness.authError) throw harness.authError;
      return { role: "admin", aal: "aal2" };
    }),
  };
});

import AdminPage from "./page";

describe("AdminPage", () => {
  beforeEach(() => {
    harness.authError = null;
  });

  it("provides the protected Admin portal destinations and retention cleanup control", async () => {
    render(await AdminPage());
    expect(screen.getByRole("heading", { name: "Administration overview" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /submitted properties/i })).toHaveAttribute("href", "/admin/listings");
    expect(screen.getByRole("link", { name: /user approvals/i })).toHaveAttribute("href", "/admin/users");
    expect(screen.getByRole("link", { name: /buyer enquiries/i })).toHaveAttribute("href", "/admin/enquiries");
    expect(screen.getByRole("link", { name: /account settings/i })).toHaveAttribute("href", "/account");
    expect(screen.getByRole("link", { name: /security/i })).toHaveAttribute("href", "/auth/mfa?next=%2Fadmin");
    expect(
      screen.getByRole("button", { name: "Run image retention cleanup" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Eligible for cleanup")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
  });

  it("blocks unauthorized callers before rendering the Admin portal", async () => {
    harness.authError = new AuthorizationError("MFA_REQUIRED");
    await expect(AdminPage()).rejects.toMatchObject({ code: "MFA_REQUIRED" });
  });
});
