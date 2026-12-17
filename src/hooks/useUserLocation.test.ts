import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUserLocation } from "./useUserLocation";

describe("useUserLocation", () => {
  const originalGeolocation = navigator.geolocation;

  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  afterEach(() => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: originalGeolocation,
    });
    vi.restoreAllMocks();
  });

  it("automatically requests location once on mount when autoRequestOnMount is enabled", () => {
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      success({
        coords: { latitude: 21.1458, longitude: 79.0882 },
      } as GeolocationPosition);
    });
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const { result, rerender } = renderHook(() => useUserLocation({ autoRequestOnMount: true }));
    rerender();
    rerender();

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
    expect(result.current.status).toBe("granted");
    expect(result.current.coords).toEqual({ latitude: 21.1458, longitude: 79.0882 });
    expect(window.sessionStorage.length).toBe(0);
    expect(window.localStorage.length).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("supports manual requestLocation triggers", () => {
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      success({
        coords: { latitude: 21.1458, longitude: 79.0882 },
      } as GeolocationPosition);
    });
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const { result } = renderHook(() => useUserLocation());
    expect(getCurrentPosition).not.toHaveBeenCalled();

    act(() => {
      result.current.requestLocation();
    });

    expect(getCurrentPosition).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
    expect(result.current.status).toBe("granted");
    expect(result.current.coords).toEqual({ latitude: 21.1458, longitude: 79.0882 });
    expect(result.current.errorMessage).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
    expect(window.localStorage.length).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    [1, /permission was denied/i],
    [2, /location is unavailable/i],
    [3, /timed out/i],
  ])("handles geolocation error code %i safely", (code, expectedPattern) => {
    const getCurrentPosition = vi.fn((_success: PositionCallback, error?: PositionErrorCallback | null) => {
      error?.({ code, message: "error" } as GeolocationPositionError);
    });
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });

    const { result } = renderHook(() => useUserLocation());
    act(() => {
      result.current.requestLocation();
    });

    expect(result.current.status).toBe("error");
    expect(result.current.coords).toBeNull();
    expect(result.current.errorMessage).toMatch(expectedPattern);
  });

  it("handles unsupported browsers without throwing", () => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: undefined,
    });

    const { result } = renderHook(() => useUserLocation());
    act(() => {
      result.current.requestLocation();
    });

    expect(result.current.status).toBe("error");
    expect(result.current.errorMessage).toMatch(/not supported/i);
  });
});
