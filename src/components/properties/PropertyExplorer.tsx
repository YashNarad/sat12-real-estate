"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Header } from "@/components/layout/Header";
import { PropertyResults } from "@/components/listings/PropertyResults";
import { PropertyMap } from "@/components/map/PropertyMap";
import { ViewToggle } from "@/components/mobile/ViewToggle";
import { PropertyFilters } from "@/components/search/PropertyFilters";
import { DEFAULT_FILTERS, useFilteredProperties } from "@/hooks/useFilteredProperties";
import { sameMapBounds, useMapBoundsFilter } from "@/hooks/useMapBoundsFilter";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { usePropertySelection } from "@/hooks/usePropertySelection";
import { useUserLocation } from "@/hooks/useUserLocation";
import { sortPropertiesByDistance } from "@/lib/geo/sortByDistance";
import type { MapBounds, MobileResultsView } from "@/types/map";
import type { Property } from "@/types/property";
import type { HomepageInventoryMode } from "@/features/properties/homepage-inventory";

interface PropertyExplorerProps {
  accountControl: ReactNode;
  initialProperties: readonly Property[];
  inventoryMode: HomepageInventoryMode;
}

export function PropertyExplorer({ accountControl, initialProperties, inventoryMode }: PropertyExplorerProps) {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [searchAsMapMoves, setSearchAsMapMoves] = useState(false);
  const [mapBounds, setMapBounds] = useState<MapBounds | null>(null);
  const [mobileView, setMobileView] = useState<MobileResultsView>("list");
  const pendingListPropertyId = useRef<string | null>(null);
  const [navigationMessage, setNavigationMessage] = useState("");
  const [resetToNagpurSequence, setResetToNagpurSequence] = useState(0);
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const userLocation = useUserLocation({ autoRequestOnMount: true });
  const filterMatchedProperties = useFilteredProperties(initialProperties, filters);
  const boundsFilteredProperties = useMapBoundsFilter(filterMatchedProperties, mapBounds, searchAsMapMoves);
  const {
    properties: listingProperties,
    distancesByPropertyId,
    allOutOfArea,
  } = sortPropertiesByDistance(boundsFilteredProperties, userLocation.coords);
  const selection = usePropertySelection(filterMatchedProperties);

  const handleResetToNagpur = useCallback(() => {
    userLocation.clearLocation();
    setResetToNagpurSequence((count) => count + 1);
  }, [userLocation]);

  const handleBoundsChange = useCallback((bounds: MapBounds) => {
    setMapBounds((current) => sameMapBounds(current, bounds) ? current : bounds);
  }, []);
  const handleSearchAsMapMovesChange = useCallback((enabled: boolean) => {
    setSearchAsMapMoves(enabled);
    if (!enabled) setMapBounds(null);
  }, []);
  const handleCardSelect = useCallback((id: string) => {
    selection.selectProperty(id);
    setMobileView("map");
  }, [selection]);
  const handleViewProperty = useCallback((id: string) => {
    const property = listingProperties.find((candidate) => candidate.id === id);
    if (!property) {
      setNavigationMessage("That property is not visible with the current filters or map bounds.");
      return;
    }
    selection.selectProperty(id);
    setMobileView("list");
    setNavigationMessage(`Showing ${property.title} in the property list.`);
    pendingListPropertyId.current = id;
  }, [listingProperties, selection]);
  useEffect(() => {
    const id = pendingListPropertyId.current;
    if (!id) return;
    const card = document.getElementById(`property-card-${id}`);
    if (!card) return;
    card.scrollIntoView?.({ behavior: "smooth", block: "center" });
    card.focus({ preventScroll: true });
    pendingListPropertyId.current = null;
  }, [mobileView, selection.selectedPropertyId]);
  const mapMounted = isDesktop || mobileView === "map";

  return (
    <>
      <Header accountControl={accountControl} currentIntent={filters.intent} onIntentChange={(intent) => setFilters((current) => ({ ...current, intent, maxPrice: null }))} />
      <PropertyFilters onChange={setFilters} value={filters} />
      <main aria-label="Nagpur property results" className="bg-white lg:p-3">
        {inventoryMode === "demo" && (
          <div aria-label="Demo listings notice" className="mx-auto mb-1 max-w-[1536px] border border-red-100 bg-red-50 px-4 py-2.5 text-sm text-zinc-700 lg:rounded-lg" role="status">
            <strong className="font-semibold text-[var(--sat-red)]">Demo Listings</strong>
            <span className="ml-2">These are sample listings for development and are not real published properties.</span>
          </div>
        )}
        {userLocation.errorMessage && (
          <div
            aria-live="polite"
            className="mx-auto mb-2 flex max-w-[1536px] items-center justify-between gap-3 border border-zinc-200 bg-zinc-50 px-4 py-2.5 text-xs text-zinc-700 lg:rounded-lg"
            role="status"
          >
            <span>{userLocation.errorMessage}</span>
            <button
              className="shrink-0 font-semibold text-[var(--sat-red)] hover:underline"
              onClick={userLocation.clearLocation}
              type="button"
            >
              Dismiss
            </button>
          </div>
        )}
        <div className="mx-auto max-w-[1536px] px-4 pt-3 lg:hidden"><ViewToggle onChange={setMobileView} value={mobileView} /></div>
        <div className="mx-auto grid max-w-[1536px] lg:min-h-[calc(100vh-183px)] lg:grid-cols-[30%_70%]">
          <aside aria-label="Interactive property map" className={`${mobileView === "map" ? "block" : "hidden"} relative min-h-[560px] overflow-hidden border-[var(--sat-border)] lg:sticky lg:top-0 lg:block lg:h-[calc(100vh-207px)] lg:min-h-[720px] lg:rounded-l-xl lg:border lg:border-r-0`}>
            {mapMounted && (
              <PropertyMap
                isLocatingUser={userLocation.status === "locating"}
                locateSequence={userLocation.locateSequence}
                onBoundsChange={handleBoundsChange}
                onClearSelection={selection.clearSelection}
                onRequestUserLocation={userLocation.requestLocation}
                onSearchAsMapMovesChange={handleSearchAsMapMovesChange}
                onSelect={selection.selectProperty}
                onViewProperty={handleViewProperty}
                properties={filterMatchedProperties}
                resetToNagpurSequence={resetToNagpurSequence}
                searchAsMapMoves={searchAsMapMoves}
                selectedPropertyId={selection.selectedPropertyId}
                userLocation={userLocation.coords}
                visible={isDesktop || mobileView === "map"}
              />
            )}
          </aside>
          <section className={`${mobileView === "list" ? "block" : "hidden"} results-pane min-w-0 border-[var(--sat-border)] bg-white px-4 py-6 sm:px-6 lg:block lg:rounded-r-xl lg:border lg:p-8`} id="results">
            {navigationMessage && <p aria-label="Property navigation status" aria-live="polite" className="sr-only" role="status">{navigationMessage}</p>}
            <PropertyResults
              allOutOfArea={allOutOfArea}
              distancesByPropertyId={distancesByPropertyId}
              emptyReason={initialProperties.length === 0 ? "inventory" : searchAsMapMoves && mapBounds !== null ? "map-bounds" : "filters"}
              intent={filters.intent}
              isLoading={false}
              onClearFilters={() => { setFilters(DEFAULT_FILTERS); setMapBounds(null); setSearchAsMapMoves(false); }}
              onResetToNagpur={handleResetToNagpur}
              onSelect={handleCardSelect}
              properties={listingProperties}
              selectedPropertyId={selection.selectedPropertyId}
            />
          </section>
        </div>
      </main>
    </>
  );
}
