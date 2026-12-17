import type { Property } from "@/types/property";
import {
  hasValidCoordinates,
  haversineDistanceKm,
  type Coordinates,
} from "./haversineDistance";

export const NAGPUR_OUT_OF_AREA_KM = 50;

export interface DistanceSortedResult {
  properties: Property[];
  distancesByPropertyId: ReadonlyMap<string, number>;
  allOutOfArea: boolean;
}

/**
 * Sorts filtered properties nearest-first when user coordinates are active.
 * Properties without valid coordinates remain visible after distance-ranked items.
 */
export function sortPropertiesByDistance(
  properties: readonly Property[],
  userLocation: Coordinates | null,
): DistanceSortedResult {
  if (!userLocation) {
    return {
      properties: [...properties],
      distancesByPropertyId: new Map(),
      allOutOfArea: false,
    };
  }

  const distancesByPropertyId = new Map<string, number>();
  const withCoords: Array<{ property: Property; distanceKm: number; index: number }> = [];
  const withoutCoords: Property[] = [];
  let hasWithinRange = false;

  properties.forEach((property, index) => {
    if (hasValidCoordinates(property)) {
      const distanceKm = haversineDistanceKm(userLocation, {
        latitude: property.latitude,
        longitude: property.longitude,
      });
      distancesByPropertyId.set(property.id, distanceKm);
      if (distanceKm <= NAGPUR_OUT_OF_AREA_KM) {
        hasWithinRange = true;
      }
      withCoords.push({ property, distanceKm, index });
    } else {
      withoutCoords.push(property);
    }
  });

  withCoords.sort((a, b) => a.distanceKm - b.distanceKm || a.index - b.index);

  return {
    properties: [...withCoords.map((entry) => entry.property), ...withoutCoords],
    distancesByPropertyId,
    allOutOfArea: properties.length > 0 && !hasWithinRange,
  };
}
