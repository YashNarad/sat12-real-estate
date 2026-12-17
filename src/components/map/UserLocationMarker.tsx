"use client";

import { useMemo } from "react";
import { Marker } from "react-leaflet";
import type { Coordinates } from "@/lib/geo/haversineDistance";
import { createUserLocationIcon } from "./mapIcons";

export function UserLocationMarker({ position }: { position: Coordinates }) {
  const icon = useMemo(() => createUserLocationIcon(), []);
  return (
    <Marker
      icon={icon}
      interactive={false}
      position={[position.latitude, position.longitude]}
      zIndexOffset={1000}
    />
  );
}
