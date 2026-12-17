import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  profile: { full_name: "Asha Deshmukh", phone: "+919876543210" } as {
    full_name: string | null;
    phone: string | null;
  } | null,
}));

vi.mock("@/lib/supabase/config", () => ({
  isOfflineLocalDev: () => false,
}));

vi.mock("@/features/auth/authorization", () => ({
  requireRole: vi.fn(async () => ({ id: "agent-1", role: "owner_agent", aal: "aal1" })),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: vi.fn(async () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: harness.profile, error: null }),
        }),
      }),
    }),
  })),
}));

vi.mock("@/app/actions/properties", () => ({
  createDraft: vi.fn(async () => ({ ok: true, message: "Created" })),
}));

import NewPropertyPage from "./page";

describe("NewPropertyPage", () => {
  beforeEach(() => {
    harness.profile = { full_name: "Asha Deshmukh", phone: "+919876543210" };
  });

  it("prefills Contact Name and Contact Phone from the agent's saved profile", async () => {
    render(await NewPropertyPage());

    expect(screen.getByLabelText("Contact Name")).toHaveValue("Asha Deshmukh");
    expect(screen.getByLabelText("Contact Phone")).toHaveValue("+919876543210");
    expect(
      screen.queryByText(/Complete your saved profile contact details/i),
    ).not.toBeInTheDocument();
  });

  it("asks the agent to complete profile details when saved profile contact info is missing", async () => {
    harness.profile = { full_name: null, phone: null };
    render(await NewPropertyPage());

    expect(screen.getByLabelText("Contact Name")).toHaveValue("");
    expect(screen.getByLabelText("Contact Phone")).toHaveValue("");
    expect(
      screen.getByText(/Complete your saved profile contact details/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Update Contact Name and Phone in Account settings/i }),
    ).toHaveAttribute("href", "/account");
  });
});
