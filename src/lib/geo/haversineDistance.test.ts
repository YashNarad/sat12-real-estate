import { describe, expect, it } from "vitest";
import { NAGPUR_PROPERTIES } from "@/data/properties";
import { NAGPUR_CENTER } from "@/lib/mapConfig";
import {
  formatDistanceKm,
  hasValidCoordinates,
  haversineDistanceKm,
} from "./haversineDistance";

describe("haversineDistance", () => {
  it("returns 0 km for identical coordinates", () => {
    const center = { latitude: NAGPUR_CENTER[0], longitude: NAGPUR_CENTER[1] };
    expect(haversineDistanceKm(center, center)).toBeCloseTo(0, 6);
  });

  it("calculates straight-line distance in km between Nagpur coordinates and sample properties", () => {
    const dharampethOrigin = { latitude: 21.1394, longitude: 79.0607 };
    const sample = NAGPUR_PROPERTIES[0];
    const distance = haversineDistanceKm(dharampethOrigin, {
      latitude: sample.latitude,
      longitude: sample.longitude,
    });

    expect(distance).toBeGreaterThanOrEqual(0);
    expect(distance).toBeLessThan(25);

    // Nagpur Zero Mile to Mumbai (~684 km straight line)
    const nagpur = { latitude: 21.1458, longitude: 79.0882 };
    const mumbai = { latitude: 19.076, longitude: 72.8777 };
    const nagpurToMumbai = haversineDistanceKm(nagpur, mumbai);
    expect(nagpurToMumbai).toBeGreaterThan(670);
    expect(nagpurToMumbai).toBeLessThan(700);
  });

  it("validates coordinates and formats distances cleanly", () => {
    expect(hasValidCoordinates({ latitude: 21.1458, longitude: 79.0882 })).toBe(true);
    expect(hasValidCoordinates({ latitude: Number.NaN, longitude: 79.0882 })).toBe(false);
    expect(hasValidCoordinates({ latitude: 95, longitude: 79.0882 })).toBe(false);
    expect(hasValidCoordinates(null)).toBe(false);

    expect(formatDistanceKm(2.43)).toBe("2.4 km away");
    expect(formatDistanceKm(0.02)).toBe("0.1 km away");
  });
});
