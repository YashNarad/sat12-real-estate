import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NAGPUR_PROPERTIES } from "@/data/properties";
import { PropertyExplorer } from "./PropertyExplorer";

vi.mock("@/components/map/PropertyMap", () => ({
  PropertyMap: ({
    userLocation,
    onRequestUserLocation,
    resetToNagpurSequence,
  }: {
    userLocation?: { latitude: number; longitude: number } | null;
    onRequestUserLocation?: () => void;
    resetToNagpurSequence?: number;
  }) => (
    <div data-reset-seq={resetToNagpurSequence ?? 0} data-testid="mock-map">
      <button onClick={onRequestUserLocation} type="button">
        Near me
      </button>
      {userLocation && <span>You are here</span>}
    </div>
  ),
}));

describe("PropertyExplorer Near Me integration", () => {
  const originalGeolocation = navigator.geolocation;

  beforeEach(() => {
    window.sessionStorage.clear();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("1024px"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: originalGeolocation,
    });
    vi.restoreAllMocks();
  });

  it("automatically requests geolocation once on homepage entry without showing a custom invitation, even across rerenders", () => {
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });

    const { rerender } = render(
      <PropertyExplorer
        accountControl={<span>Account</span>}
        initialProperties={NAGPUR_PROPERTIES.slice(0, 3)}
        inventoryMode="published"
      />,
    );
    rerender(
      <PropertyExplorer
        accountControl={<span>Account</span>}
        initialProperties={NAGPUR_PROPERTIES.slice(0, 3)}
        inventoryMode="published"
      />,
    );

    expect(screen.queryByText("Find properties near you")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Allow location" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Not now" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Near me" })).toBeInTheDocument();
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  });

  it("locates on homepage entry, preserves filters, resets to Nagpur, and supports manual Near me retry", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const sample = NAGPUR_PROPERTIES;
    const firstRent = sample.find((p) => p.listingIntent === "Rent") ?? sample[0];

    let lat = 19.076;
    let lon = 72.8777;
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      success({ coords: { latitude: lat, longitude: lon } } as GeolocationPosition);
    });
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });

    render(
      <PropertyExplorer
        accountControl={<span>Account</span>}
        initialProperties={sample}
        inventoryMode="published"
      />,
    );

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(screen.getByText("You are here")).toBeInTheDocument();
    expect(screen.getByText("No listings within 50 km — showing all Nagpur properties.")).toBeInTheDocument();
    expect(screen.getAllByText(/km away/).length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Rent" }));
    const rentCountBefore = screen.getAllByTestId("property-card").length;

    await user.click(screen.getByRole("button", { name: "Reset to Nagpur" }));
    expect(screen.queryByText("You are here")).not.toBeInTheDocument();
    expect(screen.queryByText(/km away/)).not.toBeInTheDocument();
    expect(screen.getByTestId("mock-map")).toHaveAttribute("data-reset-seq", "1");
    expect(screen.getAllByTestId("property-card")).toHaveLength(rentCountBefore);

    lat = firstRent.latitude;
    lon = firstRent.longitude;
    await user.click(screen.getByRole("button", { name: "Near me" }));
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(screen.getByText("You are here")).toBeInTheDocument();
    const firstCard = screen.getAllByTestId("property-card")[0];
    expect(within(firstCard).getByText(/km away/)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("shows a dismissible error message when permission is denied and allows manual retry", async () => {
    const user = userEvent.setup();
    let shouldDeny = true;
    const getCurrentPosition = vi.fn((success: PositionCallback, error?: PositionErrorCallback | null) => {
      if (shouldDeny) {
        error?.({ code: 1, message: "User denied Geolocation" } as GeolocationPositionError);
      } else {
        success({
          coords: {
            latitude: NAGPUR_PROPERTIES[0].latitude,
            longitude: NAGPUR_PROPERTIES[0].longitude,
          },
        } as GeolocationPosition);
      }
    });
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });

    render(
      <PropertyExplorer
        accountControl={<span>Account</span>}
        initialProperties={NAGPUR_PROPERTIES.slice(0, 3)}
        inventoryMode="published"
      />,
    );

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/location permission was denied/i)).toBeInTheDocument();
    expect(screen.getAllByTestId("property-card")).toHaveLength(3);

    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(/location permission was denied/i)).not.toBeInTheDocument();

    shouldDeny = false;
    await user.click(screen.getByRole("button", { name: "Near me" }));
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(screen.getByText("You are here")).toBeInTheDocument();
  });
});
