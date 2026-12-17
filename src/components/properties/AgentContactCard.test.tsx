import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentContactCard } from "./AgentContactCard";

describe("AgentContactCard", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("hides the phone number initially and reveals Call + WhatsApp actions after clicking Show Phone Number", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          contactName: "Asha Deshmukh",
          contactPhone: "+919876543210",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(
      <AgentContactCard
        contactName="Asha Deshmukh"
        propertyId="11111111-1111-4111-8111-111111111111"
      />,
    );

    expect(screen.getByText(/Listed by:/)).toBeInTheDocument();
    expect(screen.getByText("Asha Deshmukh")).toBeInTheDocument();
    expect(container.innerHTML).not.toContain("9876543210");

    await user.click(screen.getByRole("button", { name: /Show Phone Number/i }));

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/properties/11111111-1111-4111-8111-111111111111/contact",
      { method: "POST", cache: "no-store" },
    );
    await waitFor(() => {
      expect(screen.getByText("+91 98765 43210")).toBeInTheDocument();
    });
    expect(screen.getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:%2B919876543210");
    expect(screen.getByRole("link", { name: "WhatsApp" })).toHaveAttribute(
      "href",
      "https://wa.me/919876543210",
    );
  });

  it("shows an error without rendering any fake phone number when the reveal request fails", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ ok: false, message: "Too many phone number requests. Please try again later." }),
          { status: 429 },
        ),
      ),
    );

    render(
      <AgentContactCard
        contactName="Asha Deshmukh"
        propertyId="11111111-1111-4111-8111-111111111111"
      />,
    );

    await user.click(screen.getByRole("button", { name: /Show Phone Number/i }));
    expect(await screen.findByText(/Too many phone number requests/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Call" })).not.toBeInTheDocument();
  });
});
