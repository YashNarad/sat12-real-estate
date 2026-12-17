"use client";

import { SearchX } from "lucide-react";
import { useMemo, useState } from "react";
import { LoadingSkeleton } from "@/components/ui/LoadingSkeleton";
import type { Property } from "@/types/property";
import { ListingsHeader, type PropertySort, type PropertyView } from "./ListingsHeader";
import { PropertyList } from "./PropertyList";

interface PropertyResultsProps {
  properties: readonly Property[];
  isLoading: boolean;
  selectedPropertyId: string | null;
  onSelect: (id: string) => void;
  onClearFilters: () => void;
  distancesByPropertyId?: ReadonlyMap<string, number>;
  allOutOfArea?: boolean;
  onResetToNagpur?: () => void;
  intent?: "Buy" | "Rent";
  emptyReason?: "inventory" | "filters" | "map-bounds";
}

export function PropertyResults({
  properties,
  isLoading,
  selectedPropertyId,
  onSelect,
  onClearFilters,
  distancesByPropertyId,
  allOutOfArea = false,
  onResetToNagpur,
  intent = "Buy",
  emptyReason = "filters",
}: PropertyResultsProps) {
  const [sort, setSort] = useState<PropertySort>("relevance");
  const [view, setView] = useState<PropertyView>("grid");
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() => new Set());
  const sortedProperties = useMemo(() => {
    const next = [...properties];
    if (sort === "price-low") next.sort((a, b) => a.price - b.price);
    if (sort === "price-high") next.sort((a, b) => b.price - a.price);
    if (sort === "area-high") next.sort((a, b) => b.areaSqFt - a.areaSqFt);
    return next;
  }, [properties, sort]);
  const toggleFavorite = (id: string) => setFavoriteIds((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  if (isLoading) return <LoadingSkeleton />;
  if (properties.length === 0) return <div aria-live="polite" className="grid min-h-[420px] place-items-center rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-6 text-center" role="status"><div><SearchX className="mx-auto text-zinc-400" size={36} /><h2 className="mt-4 text-xl font-semibold">{emptyReason === "inventory" ? "No published properties yet" : "No properties found"}</h2><p className="mt-2 text-sm text-zinc-500">{emptyReason === "inventory" ? "Verified Nagpur listings will appear here after publication." : emptyReason === "map-bounds" ? "Move the map or turn off map search to see more properties." : "Try changing your location, budget, or property type."}</p>{emptyReason !== "inventory" && <button className="mt-5 rounded-lg bg-[var(--sat-red)] px-5 py-3 text-sm font-semibold text-white" onClick={onClearFilters} type="button">Clear all filters</button>}</div></div>;

  return (
    <>
      <ListingsHeader count={properties.length} intent={intent} onSortChange={setSort} onViewChange={setView} sort={sort} view={view} />
      {allOutOfArea && (
        <div
          aria-live="polite"
          className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
          role="status"
        >
          <p className="font-medium">No listings within 50 km — showing all Nagpur properties.</p>
          {onResetToNagpur && (
            <button
              className="rounded-lg border border-amber-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-amber-950 transition-colors hover:bg-amber-100"
              onClick={onResetToNagpur}
              type="button"
            >
              Reset to Nagpur
            </button>
          )}
        </div>
      )}
      <PropertyList distancesByPropertyId={distancesByPropertyId} favoriteIds={favoriteIds} onSelect={onSelect} onToggleFavorite={toggleFavorite} properties={sortedProperties} selectedPropertyId={selectedPropertyId} view={view} />
    </>
  );
}
