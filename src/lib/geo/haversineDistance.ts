export interface Coordinates {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Checks whether an object carries finite, in-range geographic coordinates.
 */
export function hasValidCoordinates(
  value: { latitude?: number | null; longitude?: number | null } | null | undefined,
): value is Coordinates {
  if (!value) return false;
  const { latitude, longitude } = value;
  return (
    typeof latitude === "number" &&
    typeof longitude === "number" &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

/**
 * Calculates the straight-line great-circle distance in kilometres using Haversine.
 */
export function haversineDistanceKm(origin: Coordinates, destination: Coordinates): number {
  const deltaLat = toRadians(destination.latitude - origin.latitude);
  const deltaLon = toRadians(destination.longitude - origin.longitude);
  const originLatRad = toRadians(origin.latitude);
  const destLatRad = toRadians(destination.latitude);

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(originLatRad) * Math.cos(destLatRad) * Math.sin(deltaLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return EARTH_RADIUS_KM * c;
}

/**
 * Formats a distance in kilometres for display on property cards.
 */
export function formatDistanceKm(distanceKm: number): string {
  const rounded = distanceKm < 0.1 && distanceKm > 0 ? 0.1 : distanceKm;
  return `${rounded.toFixed(1)} km away`;
}
