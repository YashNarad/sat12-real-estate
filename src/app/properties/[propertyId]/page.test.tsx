import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BuyerSessionResult } from "@/features/auth/authorization";
import type { Property } from "@/types/property";

const PROPERTY_ID = "11111111-1111-4111-8111-111111111111";
const harness = vi.hoisted(() => ({
  property: null as Property | null,
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
  resolveBuyerSession: vi.fn(async (): Promise<BuyerSessionResult> => ({ status: "anonymous" })),
  enquiryFormProps: null as Record<string, unknown> | null,
}));

vi.mock("next/navigation", () => ({ notFound: harness.notFound }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
vi.mock("@/features/properties/supabase-repository", () => ({
  getPublishedProperty: vi.fn(async () => harness.property),
  getPublishedPropertyContactName: vi.fn(async () => "Asha Deshmukh"),
}));
vi.mock("@/features/auth/authorization", () => ({
  resolveBuyerSession: harness.resolveBuyerSession,
}));
vi.mock("@/components/layout/HeaderAccount", () => ({
  HeaderAccount: () => <span>Account menu</span>,
  HeaderAccountFallback: () => <span>Loading account</span>,
}));
vi.mock("@/components/properties/PropertyLocationMap", () => ({
  PropertyLocationMap: ({ property }: { property: Property }) => <div aria-label={`Map showing ${property.title}`} />,
}));
vi.mock("@/components/enquiries/EnquiryForm", () => ({
  EnquiryForm: (props: Record<string, unknown>) => {
    harness.enquiryFormProps = props;
    const propertyTitle = String(props.propertyTitle ?? "");
    const submissionEnabled = Boolean(props.submissionEnabled);
    const isAuthenticated = Boolean(props.isAuthenticated);
    return (
      <div aria-label={`Enquiry form for ${propertyTitle}`}>
        {!submissionEnabled ? "Enquiries unavailable" : isAuthenticated ? "Enabled signed-in" : "Sign-in prompt"}
      </div>
    );
  },
}));

import { PropertyDetailsContent } from "@/components/properties/PropertyDetailsContent";
import { generateMetadata } from "./page";

const publishedProperty: Property = {
  id: PROPERTY_ID,
  title: "2 BHK Apartment for Sale in Nagpur",
  description: "A bright, well-connected apartment with generous living space.",
  listingIntent: "Buy",
  propertyType: "Apartment",
  price: 7_500_000,
  locality: "Dharampeth",
  city: "Nagpur",
  state: "Maharashtra",
  postalCode: "440010",
  latitude: 21.1458,
  longitude: 79.0882,
  image: { src: "/front.webp", alt: "Front elevation", kind: "listing" },
  images: [
    { src: "/front.webp", alt: "Front elevation", kind: "listing" },
    { src: "/living.webp", alt: "Living room", kind: "listing" },
  ],
  bedrooms: 2,
  bathrooms: 2,
  areaSqFt: 1200,
  status: "Ready to Move",
  reraApproved: true,
  reraNumber: "P50500001234",
  badge: "Featured",
};

describe("public property details", () => {
  const originalEnquiriesEnabled = process.env.SAT12_ENQUIRIES_ENABLED;

  beforeEach(() => {
    vi.clearAllMocks();
    harness.property = null;
    harness.enquiryFormProps = null;
    harness.resolveBuyerSession.mockResolvedValue({ status: "anonymous" });
    delete process.env.SAT12_ENQUIRIES_ENABLED;
  });

  afterEach(() => {
    if (originalEnquiriesEnabled === undefined) {
      delete process.env.SAT12_ENQUIRIES_ENABLED;
    } else {
      process.env.SAT12_ENQUIRIES_ENABLED = originalEnquiriesEnabled;
    }
  });

  it("renders only the resolved published property with gallery, facts, map, and safe enquiry state", async () => {
    harness.property = publishedProperty;
    render(await PropertyDetailsContent({ propertyId: PROPERTY_ID }));

    expect(screen.getByRole("heading", { name: publishedProperty.title })).toBeInTheDocument();
    expect(screen.getByText(publishedProperty.description!)).toBeInTheDocument();
    expect(screen.getByText("P50500001234")).toBeInTheDocument();
    expect(screen.getByText("1 / 2")).toBeInTheDocument();
    expect(screen.getByLabelText(`Map showing ${publishedProperty.title}`)).toBeInTheDocument();
    expect(screen.getByLabelText(`Enquiry form for ${publishedProperty.title}`)).toHaveTextContent("Enquiries unavailable");
    expect(screen.queryByText(/owner email|owner phone/i)).not.toBeInTheDocument();
    expect(harness.resolveBuyerSession).not.toHaveBeenCalled();
    expect(harness.enquiryFormProps).toEqual({
      propertyId: PROPERTY_ID,
      propertyTitle: publishedProperty.title,
      submissionEnabled: false,
      isAuthenticated: false,
    });
  });

  it("resolves authentication state server-side and passes only boolean isAuthenticated when enabled", async () => {
    process.env.SAT12_ENQUIRIES_ENABLED = "true";
    harness.property = publishedProperty;
    harness.resolveBuyerSession.mockResolvedValueOnce({
      status: "authenticated",
      id: "51000000-0000-4000-8000-000000000003",
    });

    render(await PropertyDetailsContent({ propertyId: PROPERTY_ID }));

    expect(harness.resolveBuyerSession).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText(`Enquiry form for ${publishedProperty.title}`)).toHaveTextContent("Enabled signed-in");
    expect(harness.enquiryFormProps).toEqual({
      propertyId: PROPERTY_ID,
      propertyTitle: publishedProperty.title,
      submissionEnabled: true,
      isAuthenticated: true,
    });
    expect(JSON.stringify(harness.enquiryFormProps)).not.toContain("51000000-0000-4000-8000-000000000003");
  });

  it("passes isAuthenticated=false when buyer session is anonymous or failed while enquiries are enabled", async () => {
    process.env.SAT12_ENQUIRIES_ENABLED = "true";
    harness.property = publishedProperty;
    harness.resolveBuyerSession.mockResolvedValueOnce({ status: "anonymous" });

    render(await PropertyDetailsContent({ propertyId: PROPERTY_ID }));
    expect(screen.getByLabelText(`Enquiry form for ${publishedProperty.title}`)).toHaveTextContent("Sign-in prompt");
    expect(harness.enquiryFormProps).toEqual({
      propertyId: PROPERTY_ID,
      propertyTitle: publishedProperty.title,
      submissionEnabled: true,
      isAuthenticated: false,
    });

    harness.resolveBuyerSession.mockResolvedValueOnce({ status: "failed", code: "AUTH_REQUIRED" });
    render(await PropertyDetailsContent({ propertyId: PROPERTY_ID }));
    expect(harness.enquiryFormProps).toEqual({
      propertyId: PROPERTY_ID,
      propertyTitle: publishedProperty.title,
      submissionEnabled: true,
      isAuthenticated: false,
    });
  });

  it("returns the same 404 for unavailable and malformed public IDs", async () => {
    harness.property = null;
    await expect(PropertyDetailsContent({ propertyId: PROPERTY_ID })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(PropertyDetailsContent({ propertyId: "not-a-uuid" })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("builds useful metadata without publishing expiring signed image URLs", async () => {
    harness.property = publishedProperty;
    const metadata = await generateMetadata({ params: Promise.resolve({ propertyId: PROPERTY_ID }) });

    expect(metadata.title).toBe(`${publishedProperty.title} | SAT12`);
    expect(metadata.alternates).toEqual({ canonical: `/properties/${PROPERTY_ID}` });
    expect(JSON.stringify(metadata)).not.toContain("/storage/v1/object/sign/");
  });
});
