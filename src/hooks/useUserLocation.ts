"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { hasValidCoordinates, type Coordinates } from "@/lib/geo/haversineDistance";

export type UserLocationStatus = "idle" | "locating" | "granted" | "error";

export interface UseUserLocationResult {
  coords: Coordinates | null;
  status: UserLocationStatus;
  errorMessage: string | null;
  locateSequence: number;
  requestLocation: () => void;
  clearLocation: () => void;
}

function mapGeolocationError(error: { code?: number } | null | undefined): string {
  switch (error?.code) {
    case 1:
      return "Location permission was denied. You can still browse all Nagpur properties or enable location in your browser settings.";
    case 2:
      return "Your current location is unavailable right now. Showing Nagpur properties.";
    case 3:
      return "Location request timed out. Please try again.";
    default:
      return "Unable to determine your location right now. Showing Nagpur properties.";
  }
}

/**
 * Manages client-only browser geolocation state without persisting coordinates.
 */
export function useUserLocation(options: { autoRequestOnMount?: boolean } = {}): UseUserLocationResult {
  const { autoRequestOnMount = false } = options;
  const [coords, setCoords] = useState<Coordinates | null>(null);
  const [status, setStatus] = useState<UserLocationStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [locateSequence, setLocateSequence] = useState(0);
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const hasAutoRequestedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const attemptLocation = useCallback((trigger: "auto" | "manual") => {
    if (typeof navigator === "undefined" || !navigator.geolocation?.getCurrentPosition) {
      if (trigger === "manual") {
        setStatus("error");
        setErrorMessage("Location access is not supported by your browser.");
      }
      return;
    }

    const requestId = ++requestIdRef.current;
    setStatus("locating");
    setErrorMessage(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (!mountedRef.current || requestId !== requestIdRef.current) return;
        const nextCoords = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        if (!hasValidCoordinates(nextCoords)) {
          setStatus("error");
          setErrorMessage("Unable to determine your location right now. Showing Nagpur properties.");
          return;
        }
        setCoords(nextCoords);
        setStatus("granted");
        setErrorMessage(null);
        setLocateSequence((count) => count + 1);
      },
      (error) => {
        if (!mountedRef.current || requestId !== requestIdRef.current) return;
        setStatus("error");
        setErrorMessage(mapGeolocationError(error));
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 300000,
      },
    );
  }, []);

  const requestLocation = useCallback(() => {
    attemptLocation("manual");
  }, [attemptLocation]);

  const clearLocation = useCallback(() => {
    requestIdRef.current += 1;
    setCoords(null);
    setStatus("idle");
    setErrorMessage(null);
  }, []);

  useEffect(() => {
    if (!autoRequestOnMount || hasAutoRequestedRef.current) return;
    hasAutoRequestedRef.current = true;
    attemptLocation("auto");
  }, [attemptLocation, autoRequestOnMount]);

  return {
    coords,
    status,
    errorMessage,
    locateSequence,
    requestLocation,
    clearLocation,
  };
}
