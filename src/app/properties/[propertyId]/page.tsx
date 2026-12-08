import type { Metadata } from "next";
import { Suspense } from "react";

import {
  isAllowedPublicPropertyId,
  PropertyDetailsContent,
} from "@/components/properties/PropertyDetailsContent";
import { getPublishedProperty } from "@/features/properties/supabase-repository";

export async function generateMetadata({ params }: { params: Promise<{ propertyId: string }> }): Promise<Metadata> {
  const { propertyId } = await params;
  if (!isAllowedPublicPropertyId(propertyId)) return { title: "Property not found | SAT12" };
  const property = await getPublishedProperty(propertyId);
  if (!property) return { title: "Property not found | SAT12" };
  const description = property.description ?? `${property.propertyType} for ${property.listingIntent.toLowerCase()} in ${property.locality}, ${property.city}.`;
  return {
    title: `${property.title} | SAT12`,
    description,
    alternates: { canonical: `/properties/${property.id}` },
    openGraph: { title: property.title, description, type: "website", url: `/properties/${property.id}` },
  };
}

async function ResolvedPropertyPage({ params }: { params: Promise<{ propertyId: string }> }) {
  const { propertyId } = await params;
  return <PropertyDetailsContent propertyId={propertyId} />;
}

export default function PropertyDetailsPage({ params }: { params: Promise<{ propertyId: string }> }) {
  return <Suspense fallback={<PropertyDetailsLoading />}><ResolvedPropertyPage params={params} /></Suspense>;
}

function PropertyDetailsLoading() {
  return <div aria-label="Loading property details" className="min-h-screen animate-pulse bg-zinc-100" role="status" />;
}
