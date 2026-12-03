import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TripMap } from "./TripMap";

const handlers = vi.hoisted(() => new Map<string, Set<(payload: unknown) => void>>());
const socketMock = vi.hoisted(() => ({
  on: vi.fn((event: string, fn: (payload: unknown) => void) => {
    const set = handlers.get(event) ?? new Set();
    set.add(fn);
    handlers.set(event, set);
    return () => set.delete(fn);
  }),
  emit: vi.fn(),
  emitWithAck: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("../../lib/socket", () => ({ chatSocket: socketMock }));

vi.mock("./TripMapCanvas", () => ({
  TripMapCanvas: ({ markers }: { markers: { id: string; lat: number; lng: number }[] }) => (
    <div data-testid="trip-map-canvas" data-markers={JSON.stringify(markers)} />
  ),
}));

vi.mock("../../lib/map-config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/map-config")>()),
  fetchRoute: vi.fn().mockResolvedValue({
    distanceMeters: 6000,
    durationSeconds: 900,
    coordinates: [
      [90.41, 23.81],
      [90.39, 23.75],
    ],
  }),
}));

function emitServerEvent(event: string, payload: unknown) {
  for (const fn of handlers.get(event) ?? []) fn(payload);
}

const pickup = { lat: 23.81, lng: 90.41 };
const destination = { lat: 23.75, lng: 90.39 };

describe("TripMap live tracking & Google Maps navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    handlers.clear();
  });

  it("hides live tracking and Google Maps navigation before the ride starts (ACCEPTED)", async () => {
    const watchPosition = vi.fn();
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { watchPosition, clearWatch: vi.fn() },
    });

    render(<TripMap pickup={pickup} destination={destination} activityId="a1" status="ACCEPTED" participant isRider peerName="Rina" />);

    expect(await screen.findByText(/6(\.0)? km by road/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Navigate with Google Maps" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /location/i })).not.toBeInTheDocument();
    expect(watchPosition).not.toHaveBeenCalled();
  });

  it("automatically starts Rider GPS sharing in IN_PROGRESS, shows Google Maps link with current origin, and stops on unmount", async () => {
    const clearWatch = vi.fn();
    const watchPosition = vi.fn((success: PositionCallback) => {
      success({
        coords: { latitude: 23.78, longitude: 90.40, accuracy: 18, heading: 180, speed: 9 } as GeolocationCoordinates,
        timestamp: Date.now(),
        toJSON: () => ({}),
      });
      return 42;
    });
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { watchPosition, clearWatch },
    });

    const { unmount } = render(
      <TripMap pickup={pickup} destination={destination} activityId="a1" status="IN_PROGRESS" participant isRider peerName="Rina" />,
    );

    await waitFor(() => expect(socketMock.emitWithAck).toHaveBeenCalledWith("location:share", expect.objectContaining({ activityId: "a1", lat: 23.78, lng: 90.40 })));

    const navLink = screen.getByRole("link", { name: "Navigate with Google Maps" });
    expect(navLink).toHaveAttribute("target", "_blank");
    const href = new URL(navLink.getAttribute("href")!);
    expect(href.searchParams.get("origin")).toBe("23.780000,90.400000");
    expect(href.searchParams.get("destination")).toBe("23.750000,90.390000");

    // Pause sharing manually -> emits location:stop
    await userEvent.click(screen.getByRole("button", { name: "Stop sharing my location" }));
    expect(socketMock.emit).toHaveBeenCalledWith("location:stop", { activityId: "a1" });
    unmount();
    expect(clearWatch).toHaveBeenCalled();
  });

  it("handles Rider GPS permission denial and weak signal gracefully", async () => {
    let errorCb: PositionErrorCallback | null = null;
    let successCb: PositionCallback | null = null;
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        watchPosition: vi.fn((s: PositionCallback, e: PositionErrorCallback) => {
          successCb = s;
          errorCb = e;
          return 7;
        }),
        clearWatch: vi.fn(),
      },
    });

    render(<TripMap pickup={pickup} destination={destination} activityId="a1" status="IN_PROGRESS" participant isRider />);

    // First simulate weak GPS accuracy (> 150m)
    act(() => {
      successCb?.({
        coords: { latitude: 23.78, longitude: 90.40, accuracy: 250, heading: null, speed: null } as GeolocationCoordinates,
        timestamp: Date.now(),
        toJSON: () => ({}),
      });
    });
    expect(await screen.findByText(/GPS signal is weak/i)).toBeInTheDocument();

    // Then simulate permission denied
    act(() => {
      errorCb?.({ code: 1, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: "denied" });
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(/Location access is blocked/i);
  });

  it("shows Rider live location, ride progress, remaining ETA, and traffic disclaimer to the Passenger without Navigation button", async () => {
    const watchPosition = vi.fn();
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { watchPosition, clearWatch: vi.fn() },
    });

    render(<TripMap pickup={pickup} destination={destination} activityId="a1" status="IN_PROGRESS" participant isRider={false} peerName="Karim" />);

    expect(screen.queryByRole("link", { name: "Navigate with Google Maps" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Share my live location" })).not.toBeInTheDocument();
    expect(screen.getByText(/Waiting for the rider's live location/i)).toBeInTheDocument();
    expect(watchPosition).not.toHaveBeenCalled();

    // Emit Rider location half-way between pickup and destination (23.78, 90.40 -> ~3.3 km left)
    act(() => {
      emitServerEvent("location:update", {
        activityId: "a1",
        userId: "rider-1",
        lat: 23.78,
        lng: 90.4,
        accuracy: 10,
        at: new Date().toISOString(),
      });
    });

    expect(await screen.findByText(/Karim is sharing their live location/i)).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Ride progress" })).toBeInTheDocument();
    expect(screen.getByText(/Reaches the destination in about/i)).toBeInTheDocument();
    expect(screen.getByText(/does not include live traffic/i)).toBeInTheDocument();
  });
});
