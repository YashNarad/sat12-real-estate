import { divIcon, type DivIcon } from "leaflet";
import { formatINR } from "@/lib/formatters";
import type { Property } from "@/types/property";

export function createPropertyIcon(property: Property, selected: boolean): DivIcon {
  return divIcon({
    className: `sat-map-marker${selected ? " is-selected" : ""}`,
    html: `<span>${formatINR(property.price, property.listingIntent)}</span>`,
    iconAnchor: [32, 20],
    iconSize: [64, 40],
  });
}

export function createClusterIcon(cluster: { getChildCount: () => number }): DivIcon {
  return divIcon({
    className: "sat-map-cluster",
    html: `<span>${cluster.getChildCount()}</span>`,
    iconAnchor: [24, 24],
    iconSize: [48, 48],
  });
}

export function createUserLocationIcon(): DivIcon {
  return divIcon({
    className: "sat-user-location-marker",
    html: `<span class="sat-user-location-wrap"><span class="sat-user-location-pulse" aria-hidden="true"></span><svg class="sat-user-location-pin" viewBox="0 0 28 36" width="28" height="36" aria-hidden="true"><path d="M14 1C7.373 1 2 6.373 2 13c0 8.5 12 21 12 21s12-12.5 12-21C26 6.373 20.627 1 14 1Z" fill="#2563eb" stroke="#ffffff" stroke-width="2.5"/><circle cx="14" cy="13" r="4.5" fill="#ffffff"/></svg><span class="sat-user-location-label">You are here</span></span>`,
    iconAnchor: [14, 34],
    iconSize: [28, 36],
  });
}
