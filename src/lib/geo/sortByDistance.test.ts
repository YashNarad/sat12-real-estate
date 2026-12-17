import { describe, expect, it } from "vitest";
import { NAGPUR_PROPERTIES } from "@/data/properties";
import type { Property } from "@/types/property";
import { sortPropertiesByDistance } from "./sortByDistance";

function makeProperty(overrides: Partial<Property> & { id: string }): Property {
  return {
    ...NAGPUR_PROPERTIES[0],
    ...overrides,
  };
}

describe("sortPropertiesByDistance", () => {
  it("preserves original order when Near Me is inactive", () => {
    const input = NAGPUR_PROPERTIES.slice(0, 3);
    const result = sortPropertiesByDistance(input, null);
    expect(result.properties.map((p) => p.id)).toEqual(input.map((p) => p.id));
    expect(result.distancesByPropertyId.size).toBe(0);
    expect(result.allOutOfArea).toBe(false);
  });

  it("sorts nearest-first and places properties without valid coordinates after ranked ones", () => {
    const user = { latitude: 21.1458, longitude: 79.0882 };
    const far = makeProperty({ id: "far", latitude: 21.25, longitude: 79.15 });
    const near = makeProperty({ id: "near", latitude: 21.146, longitude: 79.089 });
    const invalidCoords = makeProperty({ id: "no-coords", latitude: Number.NaN, longitude: Number.NaN });

    const result = sortPropertiesByDistance([far, invalidCoords, near], user);
    expect(result.properties.map((p) => p.id)).toEqual(["near", "far", "no-coords"]);
    expect(result.distancesByPropertyId.has("near")).toBe(true);
    expect(result.distancesByPropertyId.has("far")).toBe(true);
    expect(result.distancesByPropertyId.has("no-coords")).toBe(false);
    expect(result.allOutOfArea).toBe(false);
  });

  it("flags allOutOfArea when every matching listing is more than 50 km away", () => {
    const mumbaiUser = { latitude: 19.076, longitude: 72.8777 };
    const input = NAGPUR_PROPERTIES.slice(0, 2);
    const result = sortPropertiesByDistance(input, mumbaiUser);

    expect(result.allOutOfArea).toBe(true);
    expect(result.properties).toHaveLength(2);
  });
});
