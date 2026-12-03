import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { routes } from "../../app/routes";
import { ThemeProvider } from "../../app/theme-provider";
import { ToastProvider } from "../../components/toast";
import { fromDhakaInput, toDhakaInput } from "../../lib/dates";
import type { SessionState } from "../../lib/session";
import type { RideOffer, RideRequest } from "./ride-api";

const state = vi.hoisted(() => ({ current: { status: "guest" } as SessionState }));
const sessionMock = vi.hoisted(() => ({
  getState: () => state.current,
  subscribe: () => () => {},
  logout: vi.fn(),
  signIn: vi.fn(),
  updateUser: vi.fn((user: Record<string, unknown>) => {
    if (state.current.status === "authenticated") {
      state.current = { ...state.current, session: { ...state.current.session, user: user as SessionState & { user: never }["user"] } };
    }
  }),
}));

vi.mock("../../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/api")>()),
  session: sessionMock,
}));

// MapLibre needs a real browser; mock the lazy map canvases and route/geocoder calls.
vi.mock("../../components/MapPicker", () => ({ MapPicker: () => <div data-testid="map-picker" /> }));
vi.mock("../../components/RouteMapCanvas", () => ({
  RouteMapCanvas: ({
    activeTarget,
    pinMode = "markers",
    onPickPoint,
  }: {
    activeTarget: "pickup" | "destination";
    pinMode?: "markers" | "center";
    onPickPoint: (target: "pickup" | "destination", point: { lat: number; lng: number }) => void;
  }) => (
    <div data-testid="route-map-canvas" data-active={activeTarget} data-pin-mode={pinMode}>
      <button type="button" onClick={() => onPickPoint("pickup", { lat: 23.8103, lng: 90.4125 })}>
        Pick pickup on map
      </button>
      <button type="button" onClick={() => onPickPoint("destination", { lat: 23.7576, lng: 90.3899 })}>
        Pick destination on map
      </button>
      <button type="button" onClick={() => onPickPoint("destination", { lat: 23.79, lng: 90.405 })}>
        Move destination on map
      </button>
      {pinMode === "center" && (
        <button type="button" onClick={() => onPickPoint(activeTarget, { lat: 23.775, lng: 90.395 })}>
          Set from center pin
        </button>
      )}
    </div>
  ),
}));

vi.mock("../../lib/map-config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/map-config")>()),
  fetchRoute: vi.fn().mockResolvedValue({
    distanceMeters: 6200,
    durationSeconds: 900,
    coordinates: [
      [90.4125, 23.8103],
      [90.3899, 23.7576],
    ],
  }),
}));

vi.mock("../../lib/nominatim", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../lib/nominatim")>();
  return {
    ...original,
    geocoder: {
      search: vi.fn().mockResolvedValue([]),
      reverse: vi.fn(async (lat: number) => (lat > 23.8 ? "Campus gate, Dhaka" : lat > 23.78 ? "Banani, Dhaka" : "Farmgate, Dhaka")),
    },
  };
});

const accountApi = vi.hoisted(() => ({ searchSubAreas: vi.fn() }));
vi.mock("../account/account-api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../account/account-api")>()), ...accountApi }));

const rideApi = vi.hoisted(() => ({
  listRides: vi.fn(),
  getRideConfig: vi.fn(),
  estimateFare: vi.fn(),
  createRequest: vi.fn(),
  createOffer: vi.fn(),
  getRequest: vi.fn(),
  getOffer: vi.fn(),
  bookOffer: vi.fn(),
  acceptRequest: vi.fn(),
  startActivity: vi.fn(),
  endRide: vi.fn(),
}));
vi.mock("./ride-api", async (importOriginal) => ({ ...(await importOriginal<typeof import("./ride-api")>()), ...rideApi }));

const extrasApi = vi.hoisted(() => ({
  getPayment: vi.fn(),
  setPaymentMethod: vi.fn(),
  markPaid: vi.fn(),
  getReviews: vi.fn(),
}));
vi.mock("../activity/extras-api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../activity/extras-api")>()), ...extrasApi }));

const riderApi = vi.hoisted(() => ({ getRiderOverview: vi.fn(), setRiderActive: vi.fn() }));
vi.mock("../rider/rider-api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../rider/rider-api")>()), ...riderApi }));

const person = (name: string) => ({
  id: name,
  name,
  photo: null,
  university: { name: "Alpha University", shortName: "AU" },
  department: "CSE",
  isVerifiedRider: false,
  rating: null,
  completionRate: null,
  badges: [],
});
// Ride pages are lazy routes: the first load can take a moment in a full run.
const LAZY = { timeout: 15000 };
const campus = { address: "Campus gate", lat: 23.81, lng: 90.41 };
const farmgate = { address: "Farmgate", lat: 23.75, lng: 90.39 };

function request(overrides: Partial<RideRequest> = {}): RideRequest {
  return {
    kind: "REQUEST",
    id: "r1",
    status: "OPEN",
    subStatus: null,
    startTime: "2026-11-08T03:30:00.000Z",
    pickup: campus,
    destination: farmgate,
    offeredAmount: 150,
    passengerCount: 2,
    notes: null,
    routeDistanceKm: 6.2,
    subArea: { id: "s1", name: "Dhanmondi" },
    passenger: person("Rina"),
    rider: null,
    vehicle: null,
    chatId: null,
    mine: false,
    role: null,
    completionRequestedBy: null,
    createdAt: "2026-11-07T06:00:00.000Z",
    ...overrides,
  };
}

function offer(overrides: Partial<RideOffer> = {}): RideOffer {
  return {
    kind: "OFFER",
    id: "o1",
    status: "OPEN",
    closeReason: null,
    departureTime: new Date(Date.now() + 3 * 3600_000).toISOString(),
    pickup: campus,
    destination: farmgate,
    farePerSeat: 80,
    totalSeats: 3,
    seatsAvailable: 2,
    notes: null,
    routeDistanceKm: null,
    subArea: null,
    rider: { ...person("Karim"), isVerifiedRider: true },
    vehicle: { id: "v1", type: "CAR", brand: "Toyota", model: "Axio", colour: "White", seatCapacity: 4, registrationNumber: "Dhaka Metro-GA 11-••34" },
    mine: false,
    createdAt: "2026-11-07T06:00:00.000Z",
    bookings: [],
    myBooking: null,
    ...overrides,
  };
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <ThemeProvider>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </ThemeProvider>,
  );
  return router;
}

function signIn(user: Record<string, unknown> = {}) {
  state.current = {
    status: "authenticated",
    session: {
      accessToken: "token",
      expiresAt: Date.now() + 600_000,
      user: { id: "me", language: "EN", theme: "LIGHT", studentVerificationStatus: "VERIFIED", isVerifiedRider: false, riderActive: false, ...user },
    },
  } as SessionState;
}

beforeEach(() => {
  vi.clearAllMocks();
  signIn();
  rideApi.getRideConfig.mockResolvedValue({
    amount: { min: 10, max: 1000 },
    defaultRatePerKm: 15,
    passengers: { min: 1, max: 4 },
    notesMaxLength: 500,
    searchRadiusKm: [1, 2, 5],
    defaultSearchRadiusKm: 2,
    startAllowedBeforeMinutes: 30,
    earliestFromNowMinutes: 15,
    latestFromNowHours: 48,
    seats: { bike: { min: 1, max: 1 }, car: { min: 1, max: 4 } },
  });
  rideApi.estimateFare.mockResolvedValue({ distanceKm: 6.2, ratePerKm: 15, suggested: 93 });
  accountApi.searchSubAreas.mockResolvedValue([{ id: "s1", name: "Dhanmondi" }]);
});

describe("Asia/Dhaka date-time inputs", () => {
  it("shows and reads Bangladesh wall time whatever the device zone", () => {
    expect(toDhakaInput("2026-11-07T19:30:00.000Z")).toBe("2026-11-08T01:30");
    expect(fromDhakaInput("2026-11-08T01:30")).toBe("2026-11-07T19:30:00.000Z");
  });
});

describe("the Ride page (role-based visibility and Rider Mode)", () => {
  it("shows Ride Offers to passengers without a map, and shows Need a Ride", async () => {
    rideApi.listRides.mockResolvedValue({ items: [offer()], page: 1, hasMore: false, mode: "PASSENGER" });
    renderAt("/ride");

    expect(await screen.findByRole("link", { name: /Ride offer/ }, LAZY)).toHaveAttribute("href", "/ride/offers/o1");
    expect(screen.getByText("৳80 per seat")).toBeInTheDocument();
    expect(screen.getByText("2 seats left")).toBeInTheDocument();
    expect(screen.getByText("Available ride offers")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Need a Ride" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Offer a Ride" })).not.toBeInTheDocument();
    // No map on the Ride list page
    expect(screen.queryByTestId("map-picker")).not.toBeInTheDocument();
    expect(screen.queryByTestId("route-map-canvas")).not.toBeInTheDocument();
  });

  it("shows Rider Mode switch for verified riders, shows Passenger requests when ON, and toggles to OFF", async () => {
    signIn({ isVerifiedRider: true, riderActive: true });
    riderApi.getRiderOverview.mockResolvedValue({
      isVerifiedRider: true,
      riderActive: true,
      activeBlocker: null,
      vehicles: [{ id: "car", type: "CAR", brand: "Toyota", model: "Axio", colour: "White", registrationNumber: "Y", seatCapacity: 4, status: "APPROVED" }],
    });
    riderApi.setRiderActive.mockImplementation(async (active: boolean) => ({
      isVerifiedRider: true,
      riderActive: active,
      activeBlocker: null,
      vehicles: [],
    }));
    rideApi.listRides.mockResolvedValue({ items: [request()], page: 1, hasMore: false, mode: "RIDER" });

    renderAt("/ride");

    expect(await screen.findByText("Rider Mode ON", {}, LAZY)).toBeInTheDocument();
    expect(screen.getByText("Passenger ride requests")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ride request/ })).toHaveAttribute("href", "/ride/requests/r1");
    expect(screen.getByRole("link", { name: "Offer a Ride" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Need a Ride" })).not.toBeInTheDocument();

    const modeSwitch = screen.getByRole("switch", { name: /Rider Mode ON/ });
    expect(modeSwitch).toBeChecked();
    await userEvent.click(modeSwitch);
    expect(riderApi.setRiderActive).toHaveBeenCalledWith(false);
  });

  it("asks unverified users to verify first", async () => {
    signIn({ studentVerificationStatus: "PENDING" });
    renderAt("/ride");
    expect(await screen.findByText("Verify your student status to use Ride Sharing.", {}, LAZY)).toBeInTheDocument();
    expect(rideApi.listRides).not.toHaveBeenCalled();
  });
});

describe("Need a Ride: unified map-only selection & automatic fare", () => {
  it("has no manual fare or manual address inputs, checks required fields, and auto-calculates fare from the map", async () => {
    rideApi.createRequest.mockResolvedValue({ request: request({ id: "created-1" }) });
    renderAt("/ride/requests/new");

    const postBtn = await screen.findByRole("button", { name: "Post request" }, LAZY);
    // Manual fare input and manual address entry are completely removed
    expect(screen.queryByLabelText(/Offered amount/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Address$/i)).not.toBeInTheDocument();

    // Empty submission shows required field errors
    await userEvent.click(postBtn);
    expect(screen.getAllByText("Fill in this field.").length).toBeGreaterThanOrEqual(2);
    expect(rideApi.createRequest).not.toHaveBeenCalled();

    // Pick both Pickup and Destination on the combined map
    await userEvent.click(screen.getByRole("button", { name: "Pick pickup on map" }));
    await userEvent.click(screen.getByRole("button", { name: "Pick destination on map" }));

    expect(await screen.findByText("৳93 BDT")).toBeInTheDocument();
    expect(screen.getByText("Campus gate, Dhaka")).toBeInTheDocument();
    expect(screen.getByText("Farmgate, Dhaka")).toBeInTheDocument();

    // Adjusting destination recalculates fare automatically
    rideApi.estimateFare.mockResolvedValueOnce({ distanceKm: 4.0, ratePerKm: 15, suggested: 60 });
    await userEvent.click(screen.getByRole("button", { name: "Move destination on map" }));
    expect(await screen.findByText("৳60 BDT")).toBeInTheDocument();

    // Pick sub-area and submit without any manual fare field
    await userEvent.click(screen.getByRole("button", { name: /Choose a sub-area/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Dhanmondi" }));
    await userEvent.click(screen.getByRole("button", { name: "Post request" }));

    await waitFor(() => expect(rideApi.createRequest).toHaveBeenCalledTimes(1));
    const sentPayload = rideApi.createRequest.mock.calls[0][0];
    expect(sentPayload).not.toHaveProperty("offeredAmount");
    expect(sentPayload.pickup).toMatchObject({ address: "Campus gate, Dhaka", lat: 23.8103, lng: 90.4125 });
    expect(sentPayload.destination).toMatchObject({ address: "Banani, Dhaka", lat: 23.79, lng: 90.405 });
  });

  it("supports switching to fixed center-pin mode for mobile selection and keeps map-only selection", async () => {
    renderAt("/ride/requests/new");
    await screen.findByRole("button", { name: "Post request" }, LAZY);

    const centerModeBtn = screen.getByRole("button", { name: "Center pin (move map)" });
    await userEvent.click(centerModeBtn);
    expect(screen.getByTestId("route-map-canvas")).toHaveAttribute("data-pin-mode", "center");

    await userEvent.click(screen.getByRole("button", { name: "Set from center pin" }));
    expect(await screen.findByText("Farmgate, Dhaka")).toBeInTheDocument();
  });

  it("prevents submission when route calculation fails", async () => {
    rideApi.estimateFare.mockResolvedValue({ distanceKm: null, ratePerKm: 15, suggested: null });
    renderAt("/ride/requests/new");

    await screen.findByRole("button", { name: "Post request" }, LAZY);
    await userEvent.click(screen.getByRole("button", { name: "Pick pickup on map" }));
    await userEvent.click(screen.getByRole("button", { name: "Pick destination on map" }));

    expect(await screen.findByText(/Could not calculate a driving route/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Post request" })).toBeDisabled();
    expect(rideApi.createRequest).not.toHaveBeenCalled();
  });
});

describe("Offer a Ride: unified map-only selection & automatic fare", () => {
  it("calculates fare per seat automatically and prevents manual fare entry", async () => {
    signIn({ isVerifiedRider: true, riderActive: true });
    riderApi.getRiderOverview.mockResolvedValue({
      isVerifiedRider: true,
      riderActive: true,
      activeBlocker: null,
      vehicles: [{ id: "car", type: "CAR", brand: "Toyota", model: "Axio", colour: "White", registrationNumber: "Y", seatCapacity: 4, status: "APPROVED" }],
    });
    rideApi.createOffer.mockResolvedValue({ offer: offer({ id: "o-new" }) });
    renderAt("/ride/offers/new");

    await screen.findByRole("button", { name: "Post offer" }, LAZY);
    expect(screen.queryByLabelText(/Fare per seat/i)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Pick pickup on map" }));
    await userEvent.click(screen.getByRole("button", { name: "Pick destination on map" }));

    expect(await screen.findByText(/৳93 BDT/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Post offer" }));

    await waitFor(() => expect(rideApi.createOffer).toHaveBeenCalledTimes(1));
    expect(rideApi.createOffer.mock.calls[0][0]).not.toHaveProperty("farePerSeat");
  });
});

describe("an offer seen by a passenger", () => {
  it("books seats up to the seats left and shows the total", async () => {
    rideApi.getOffer.mockResolvedValue({ offer: offer() });
    rideApi.bookOffer.mockResolvedValue({ booking: { activityId: "b1" } });
    renderAt("/ride/offers/o1");

    const more = await screen.findByRole("button", { name: "One seat more" }, LAZY);
    await userEvent.click(more);
    expect(more).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Book for ৳160" }));
    expect(rideApi.bookOffer).toHaveBeenCalledWith("o1", 2);
  });

  it("shows only the passenger's own booking", async () => {
    rideApi.getOffer.mockResolvedValue({
      offer: offer({ myBooking: { activityId: "b1", status: "ACCEPTED", subStatus: "RIDE_CONFIRMED", seatsBooked: 1, amount: 80, passenger: null, chatId: "c1", createdAt: "" } }),
    });
    renderAt("/ride/offers/o1");
    expect(await screen.findByText("Your booking: 1 seat, ৳80", {}, LAZY)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Book for/ })).not.toBeInTheDocument();
  });
});

describe("Request details & accepting as an Active rider", () => {
  it("does not allow raising or editing the fare on an open own request", async () => {
    rideApi.getRequest.mockResolvedValue({ request: request({ mine: true, role: "PASSENGER" }) });
    renderAt("/ride/requests/r1");
    expect(await screen.findByRole("link", { name: "Edit" }, LAZY)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Raise amount" })).not.toBeInTheDocument();
  });

  it("offers only vehicles with enough seats and sends the chosen one", async () => {
    signIn({ isVerifiedRider: true, riderActive: true });
    riderApi.getRiderOverview.mockResolvedValue({
      isVerifiedRider: true,
      riderActive: true,
      activeBlocker: null,
      vehicles: [
        { id: "bike", type: "BIKE", brand: "Honda", model: "CB", colour: "Red", registrationNumber: "X", seatCapacity: 1, status: "APPROVED" },
        { id: "car", type: "CAR", brand: "Toyota", model: "Axio", colour: "White", registrationNumber: "Y", seatCapacity: 4, status: "APPROVED" },
      ],
    });
    rideApi.getRequest.mockResolvedValue({ request: request() });
    rideApi.acceptRequest.mockResolvedValue({ request: request({ status: "ACCEPTED" }) });
    renderAt("/ride/requests/r1");

    await userEvent.click(await screen.findByRole("button", { name: "Accept request" }, LAZY));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByRole("radio", { name: /Bike/ })).toBeDisabled();
    // The only vehicle that fits is chosen already
    expect(within(sheet).getByRole("radio", { name: /Car/ })).toBeChecked();
    await userEvent.click(within(sheet).getByRole("button", { name: "Accept request" }));
    expect(rideApi.acceptRequest).toHaveBeenCalledWith("r1", "car");
  });
});

describe("Ride Start, End & Payment Lifecycle", () => {
  it("hides Start Ride and PaymentCard from Passengers before ride starts", async () => {
    rideApi.getRequest.mockResolvedValue({
      request: request({
        status: "ACCEPTED",
        subStatus: "RIDE_CONFIRMED",
        mine: true,
        role: "PASSENGER",
        rider: { ...person("Karim"), isVerifiedRider: true },
        startTime: new Date(Date.now() + 10 * 60_000).toISOString(),
        paymentStatus: "UNPAID",
      }),
    });
    renderAt("/ride/requests/r1");

    expect(await screen.findByText(/Waiting for the rider to start the ride/i, {}, LAZY)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start Ride" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "End Ride" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Navigate with Google Maps" })).not.toBeInTheDocument();
    expect(extrasApi.getPayment).not.toHaveBeenCalled();
  });

  it("defers Start Ride for the Rider if >30 min before start, and unlocks payment + gated End Ride once started", async () => {
    // 1. Too early for Rider (>30 min before startTime)
    rideApi.getRequest.mockResolvedValueOnce({
      request: request({
        status: "ACCEPTED",
        subStatus: "RIDE_CONFIRMED",
        role: "RIDER",
        rider: { ...person("Karim"), isVerifiedRider: true },
        startTime: new Date(Date.now() + 90 * 60_000).toISOString(),
        paymentStatus: "UNPAID",
      }),
    });
    renderAt("/ride/requests/r1");
    expect(await screen.findByText(/Start Ride opens 30 minutes before pickup time/i, {}, LAZY)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start Ride" })).not.toBeInTheDocument();
    expect(extrasApi.getPayment).not.toHaveBeenCalled();
    cleanup();

    // 2. Eligible Rider starts ride -> IN_PROGRESS shows PaymentCard, blocks End Ride until PAID, then unlocks End Ride
    const eligibleStart = new Date(Date.now() + 10 * 60_000).toISOString();
    rideApi.getRequest
      .mockResolvedValueOnce({
        request: request({
          status: "ACCEPTED",
          subStatus: "RIDE_CONFIRMED",
          role: "RIDER",
          rider: { ...person("Karim"), isVerifiedRider: true },
          startTime: eligibleStart,
          paymentStatus: "UNPAID",
        }),
      })
      .mockResolvedValueOnce({
        request: request({
          status: "IN_PROGRESS",
          subStatus: "RIDE_CONFIRMED",
          role: "RIDER",
          rider: { ...person("Karim"), isVerifiedRider: true },
          startTime: eligibleStart,
          paymentStatus: "UNPAID",
        }),
      })
      .mockResolvedValueOnce({
        request: request({
          status: "IN_PROGRESS",
          subStatus: "RIDE_CONFIRMED",
          role: "RIDER",
          rider: { ...person("Karim"), isVerifiedRider: true },
          startTime: eligibleStart,
          paymentStatus: "PAID",
        }),
      })
      .mockResolvedValue({
        request: request({
          status: "COMPLETED",
          subStatus: "RIDE_CONFIRMED",
          role: "RIDER",
          rider: { ...person("Karim"), isVerifiedRider: true },
          startTime: eligibleStart,
          paymentStatus: "PAID",
        }),
      });

    rideApi.startActivity.mockResolvedValue({ activity: { id: "r1", status: "IN_PROGRESS" } });
    rideApi.endRide.mockResolvedValue({ activity: { id: "r1", status: "COMPLETED" } });
    extrasApi.getPayment.mockResolvedValue({
      available: true,
      amount: 150,
      method: "CASH",
      status: "UNPAID",
      paidAt: null,
      payee: "ME",
      canChooseMethod: true,
      canMarkPaid: true,
    });
    extrasApi.markPaid.mockResolvedValue({
      available: true,
      amount: 150,
      method: "CASH",
      status: "PAID",
      paidAt: new Date().toISOString(),
      payee: "ME",
      canChooseMethod: false,
      canMarkPaid: false,
    });
    extrasApi.getReviews.mockResolvedValue({ canReview: true, closesAt: null, mine: null, theirs: null, otherSubmitted: false });

    renderAt("/ride/requests/r1");
    expect(screen.queryByRole("link", { name: "Navigate with Google Maps" })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Start Ride" }, LAZY));
    expect(rideApi.startActivity).toHaveBeenCalledWith("r1");

    // In progress: Rider sees Navigate with Google Maps, End Ride disabled while UNPAID
    expect(await screen.findByRole("link", { name: "Navigate with Google Maps" })).toBeInTheDocument();
    const endBtn = await screen.findByRole("button", { name: "End Ride" });
    expect(endBtn).toBeDisabled();
    expect(screen.getByText(/Confirm payment above before ending the ride/i)).toBeInTheDocument();

    // Mark payment as received -> End Ride unlocks -> click End Ride -> COMPLETED
    await userEvent.click(await screen.findByRole("button", { name: "Mark as received" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Mark as received" }));
    expect(extrasApi.markPaid).toHaveBeenCalledWith("r1");

    // Note: reload returns COMPLETED on our 3rd mock or PaymentCard.onChanged sets PAID immediately before reload settles
    await waitFor(() => expect(screen.getByRole("button", { name: "End Ride" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "End Ride" }));
    expect(rideApi.endRide).toHaveBeenCalledWith("r1");
  });
});
