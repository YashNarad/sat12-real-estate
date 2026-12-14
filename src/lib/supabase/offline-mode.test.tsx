import { NextRequest } from "next/server";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  createServerClient: vi.fn(async () => {
    throw new Error("Supabase server client must not be created in offline mode");
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    connection: vi.fn(async () => undefined),
  };
});
vi.mock("next/navigation", () => ({
  notFound: harness.notFound,
  redirect: vi.fn((target: string) => {
    throw new Error(`NEXT_REDIRECT:${target}`);
  }),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: harness.createServerClient,
}));
vi.mock("@/components/layout/HeaderAccount", () => ({
  HeaderAccount: () => <span>Signed out</span>,
  HeaderAccountFallback: () => <span>Loading</span>,
}));
vi.mock("@/components/properties/PropertyExplorer", () => ({
  PropertyExplorer: ({
    inventoryMode,
    initialProperties,
  }: {
    inventoryMode: string;
    initialProperties: Array<{ id: string }>;
  }) => (
    <div data-count={initialProperties.length} data-mode={inventoryMode}>
      Explorer
    </div>
  ),
}));
vi.mock("@/components/properties/PropertyLocationMap", () => ({
  PropertyLocationMap: () => <div>Map</div>,
}));
vi.mock("@/components/enquiries/EnquiryForm", () => ({
  EnquiryForm: ({ submissionEnabled }: { submissionEnabled: boolean }) => (
    <div>{submissionEnabled ? "Enabled" : "Enquiries unavailable"}</div>
  ),
}));

import {
  loginAction,
  logoutAction,
  recoverAction,
  signupAction,
} from "@/app/actions/auth";
import { createEnquiryAction, updateEnquiryStatusAction } from "@/app/actions/enquiries";
import { approveOwnerAgent, moderateListing } from "@/app/actions/moderation";
import {
  createDraft,
  deleteDraft,
  submitListing,
  updateDraft,
} from "@/app/actions/properties";
import AccountPage from "@/app/account/page";
import AdminEnquiriesPage from "@/app/admin/enquiries/page";
import AdminLayout from "@/app/admin/layout";
import AdminListingsPage from "@/app/admin/listings/page";
import AdminUsersPage from "@/app/admin/users/page";
import { GET as authCallbackGet } from "@/app/auth/callback/route";
import MfaPage from "@/app/auth/mfa/page";
import DashboardLayout from "@/app/dashboard/layout";
import DashboardPage from "@/app/dashboard/page";
import NewPropertyPage from "@/app/dashboard/properties/new/page";
import OwnerPropertiesPage from "@/app/dashboard/properties/page";
import { PropertyDetailsContent } from "@/components/properties/PropertyDetailsContent";
import { PublishedPropertyExplorer } from "@/components/properties/PublishedPropertyExplorer";
import { NAGPUR_PROPERTIES } from "@/data/properties";
import { getHomepageAccount } from "@/features/auth/homepage-account";
import { getPublishedProperties, getPublishedProperty } from "@/features/properties/supabase-repository";

describe("SAT12 offline local development mode", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SAT12_OFFLINE_LOCAL_DEV", "true");
    harness.createServerClient.mockClear();
    harness.notFound.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("renders public homepage and detail pages from NAGPUR_PROPERTIES without creating a Supabase client", async () => {
    const list = await getPublishedProperties();
    const detail = await getPublishedProperty(NAGPUR_PROPERTIES[0].id);
    const account = await getHomepageAccount();

    expect(list).toHaveLength(NAGPUR_PROPERTIES.length);
    expect(detail?.id).toBe(NAGPUR_PROPERTIES[0].id);
    expect(account).toBeNull();

    render(await PublishedPropertyExplorer());
    expect(screen.getByText("Explorer")).toHaveAttribute("data-mode", "demo");
    expect(screen.getByText("Explorer")).toHaveAttribute(
      "data-count",
      String(NAGPUR_PROPERTIES.length),
    );

    render(await PropertyDetailsContent({ propertyId: NAGPUR_PROPERTIES[0].id }));
    expect(
      screen.getByRole("heading", { name: NAGPUR_PROPERTIES[0].title }),
    ).toBeInTheDocument();
    await expect(PropertyDetailsContent({ propertyId: "not-a-uuid" })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(harness.createServerClient).not.toHaveBeenCalled();
  });

  it("blocks dashboard, admin, account, MFA, auth callback, and mutation actions offline", async () => {
    render(await DashboardLayout({ children: <div>Child</div> }));
    render(await DashboardPage());
    render(await OwnerPropertiesPage());
    render(NewPropertyPage());
    render(await AdminLayout({ children: <div>Child</div> }));
    render(await AdminListingsPage({ searchParams: Promise.resolve({}) }));
    render(await AdminUsersPage());
    render(await AdminEnquiriesPage({ searchParams: Promise.resolve({}) }));
    render(await AccountPage());
    render(await MfaPage({ searchParams: Promise.resolve({}) }));

    expect(screen.getAllByLabelText("Offline development notice")).toHaveLength(10);

    const callbackResponse = await authCallbackGet(
      new NextRequest("http://localhost:3000/auth/callback?code=fake-code"),
    );
    expect(callbackResponse.status).toBe(307);
    expect(callbackResponse.headers.get("location")).toBe(
      "http://localhost:3000/auth/login?error=offline",
    );

    const formData = new FormData();
    const targetId = "10000000-0000-4000-8000-000000000001";
    await expect(loginAction({ ok: false, message: "" }, formData)).resolves.toMatchObject({
      ok: false,
    });
    await expect(signupAction({ ok: false, message: "" }, formData)).resolves.toMatchObject({
      ok: false,
    });
    await expect(recoverAction({ ok: false, message: "" }, formData)).resolves.toMatchObject({
      ok: false,
    });
    await expect(logoutAction()).rejects.toThrow("NEXT_REDIRECT:/");
    await expect(
      createDraft({ ok: false, code: "VALIDATION", message: "" }, formData),
    ).resolves.toMatchObject({ ok: false, code: "FORBIDDEN" });
    await expect(
      updateDraft(targetId, { ok: false, code: "VALIDATION", message: "" }, formData),
    ).resolves.toMatchObject({ ok: false, code: "FORBIDDEN" });
    await expect(deleteDraft(targetId)).resolves.toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
    await expect(submitListing(targetId)).resolves.toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
    await expect(
      approveOwnerAgent({ ok: false, message: "" }, formData),
    ).resolves.toMatchObject({ ok: false, code: "FORBIDDEN" });
    await expect(
      moderateListing({ ok: false, message: "" }, formData),
    ).resolves.toMatchObject({ ok: false, code: "FORBIDDEN" });
    await expect(
      createEnquiryAction({ ok: false, code: "BACKEND_UNAVAILABLE", message: "" }, formData),
    ).resolves.toMatchObject({ ok: false, code: "BACKEND_UNAVAILABLE" });
    await expect(
      updateEnquiryStatusAction({ ok: false, code: "FORBIDDEN", message: "" }, formData),
    ).resolves.toMatchObject({ ok: false, code: "FORBIDDEN" });

    expect(harness.createServerClient).not.toHaveBeenCalled();
  });
});
