import { beforeEach, describe, expect, it, vi } from "vitest";
import { rules } from "../../src/config/rules.js";

const { mockPrisma, mockDrivingRoute, mockBlockedUserIds, mockIsBlockedBetween, mockRunActivityTx } = vi.hoisted(() => {
  const mockPrisma = {
    user: {
      findUnique: vi.fn(),
    },
    fareSetting: {
      findFirst: vi.fn(),
    },
    subArea: {
      findFirst: vi.fn(),
    },
    activity: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
    },
    rideOffer: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    rideBooking: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    rideRequest: {
      update: vi.fn(),
    },
    carpoolPost: {
      findMany: vi.fn(),
    },
    vehicle: {
      findFirst: vi.fn(),
    },
    review: {
      findMany: vi.fn(),
      count: vi.fn(),
    },
    auditLog: {
      findMany: vi.fn(),
    },
    block: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    $queryRaw: vi.fn(),
  };

  return {
    mockPrisma,
    mockDrivingRoute: vi.fn(),
    mockBlockedUserIds: vi.fn(),
    mockIsBlockedBetween: vi.fn(),
    mockRunActivityTx: vi.fn(),
  };
});

vi.mock("../../src/lib/prisma.js", () => ({
  prisma: mockPrisma,
}));

vi.mock("../../src/modules/geo/geo.service.js", () => ({
  drivingRoute: mockDrivingRoute,
  resetGeoForTests: vi.fn(),
}));

vi.mock("../../src/modules/users/blocks.service.js", () => ({
  blockedUserIds: mockBlockedUserIds,
  isBlockedBetween: mockIsBlockedBetween,
}));

vi.mock("../../src/modules/activities/transaction.js", () => ({
  runActivityTransaction: mockRunActivityTx,
  lockUsers: vi.fn(),
}));

vi.mock("../../src/modules/activities/limits.js", () => ({
  assertCreationLimits: vi.fn(),
}));

vi.mock("../../src/modules/activities/engine.js", () => ({
  acceptActivity: vi.fn(),
  afterActivityCommit: vi.fn(),
  applyTransition: vi.fn(),
  createAcceptedActivity: vi.fn(),
  engineActivitySelect: {},
  recordCreation: vi.fn(),
}));

vi.mock("../../src/modules/activities/timers.js", () => ({
  rescheduleAfterStartChange: vi.fn(),
  rescheduleRideOfferClose: vi.fn(),
  rideOfferCloseJob: vi.fn(() => ({ jobId: "job-1" })),
  scheduleActivityTimers: vi.fn(),
}));

vi.mock("../../src/jobs/scheduler.js", () => ({
  removeTimerJobs: vi.fn(),
  scheduleTimerJobs: vi.fn(),
}));

vi.mock("../../src/modules/notifications/sub-area.service.js", () => ({
  queueSubAreaNotification: vi.fn(),
}));

vi.mock("../../src/modules/users/contact.js", () => ({
  participantPhone: vi.fn(async () => null),
  participantPhones: vi.fn(async (_viewerId: string, rows: unknown[]) => rows.map(() => null)),
}));

vi.mock("../../src/modules/users/stats.service.js", () => ({
  fillPersonStats: vi.fn(async <T>(data: T) => data),
  userStats: vi.fn(async () => ({
    rating: 4.9,
    reviewCount: 3,
    completed: 5,
    cancellations: 0,
    completionRate: 100,
    lateCancellationRate: 0,
    lateCancellationWarning: false,
    badges: [],
  })),
}));

vi.mock("../../src/modules/reviews/reviews.service.js", () => ({
  listUserReviews: vi.fn(async () => ({ reviews: [], hasMore: false })),
}));

vi.mock("../../src/modules/users/photo.js", () => ({
  photoLink: vi.fn(async () => null),
}));

vi.mock("../../src/modules/ride/ride.views.js", () => ({
  requestSelect: {},
  offerSelect: {},
  bookingSelect: {},
  personSelect: {},
  subAreaSelect: {},
  vehicleSelect: {},
  completionBy: vi.fn(() => null),
  miniProfile: vi.fn(async (u: { id: string; profile?: { fullName?: string } | null }) => ({
    id: u.id,
    name: u.profile?.fullName ?? "Student",
    photo: null,
    rating: null,
    completed: 0,
    badges: [],
  })),
  requestView: vi.fn(async (row: { id: string; creatorId: string; rideRequest: { offeredAmount: unknown; routeDistanceKm: unknown } }) => ({
    id: row.id,
    kind: "REQUEST",
    offeredAmount: Number(row.rideRequest.offeredAmount),
    routeDistanceKm: Number(row.rideRequest.routeDistanceKm),
    mine: false,
  })),
  offerView: vi.fn(async (row: { id: string; riderId: string; farePerSeat: unknown; routeDistanceKm: unknown }) => ({
    id: row.id,
    kind: "OFFER",
    farePerSeat: Number(row.farePerSeat),
    routeDistanceKm: Number(row.routeDistanceKm),
    mine: false,
  })),
  bookingView: vi.fn(async (row: { activityId: string; activity: { status: string } }) => ({
    activityId: row.activityId,
    status: row.activity.status,
  })),
}));

import { calculateRideFare, estimateFare } from "../../src/modules/ride/fare.service.js";
import {
  bookRideOffer,
  createRideOffer,
  createRideRequest,
  getRideOffer,
  getRideRequest,
  listRides,
  upgradeRideRequest,
} from "../../src/modules/ride/ride.service.js";
import { listQuery } from "../../src/modules/ride/ride.validation.js";
import { listAllOpenRequests } from "../../src/modules/all-requests/all-requests.service.js";
import { getPublicProfile } from "../../src/modules/users/public-profile.service.js";

const campus = { address: "Campus Gate", lat: 23.8103, lng: 90.4125 };
const farmgate = { address: "Farmgate", lat: 23.7576, lng: 90.3899 };
const areaId = "11111111-1111-4111-8111-111111111111";
const vehicleId = "22222222-2222-4222-8222-222222222222";
const now = new Date("2026-12-03T10:00:00.000Z");
const futureTime = new Date(now.getTime() + 3 * 60 * 60 * 1000);

beforeEach(() => {
  vi.clearAllMocks();
  mockBlockedUserIds.mockResolvedValue([]);
  mockIsBlockedBetween.mockResolvedValue(false);
  mockPrisma.subArea.findFirst.mockResolvedValue({ id: areaId });
  mockPrisma.fareSetting.findFirst.mockResolvedValue(null);
  mockDrivingRoute.mockResolvedValue({ distanceMeters: 5230, durationSeconds: 900 });
});

describe("automatic fare calculation", () => {
  it("computes route distance x configured rate, or falls back to defaultRatePerKm, clamped to [10, 1000]", async () => {
    const withDefault = await calculateRideFare(campus, farmgate, now);
    expect(withDefault).toEqual({
      distanceKm: 5.23,
      ratePerKm: rules.ride.defaultRatePerKm,
      amount: Math.round(5.23 * rules.ride.defaultRatePerKm),
    });

    mockPrisma.fareSetting.findFirst.mockResolvedValue({
      distanceThresholdKm: 5,
      ratePerKm: 10,
      rateAboveThreshold: 8,
    });
    // 5.23 km > 5 km threshold -> uses second tier rate (8)
    const aboveThreshold = await calculateRideFare(campus, farmgate, now);
    expect(aboveThreshold).toEqual({
      distanceKm: 5.23,
      ratePerKm: 8,
      amount: 42,
    });

    // 5.00 km <= 5 km threshold -> uses first tier rate (10)
    mockDrivingRoute.mockResolvedValue({ distanceMeters: 5000, durationSeconds: 800 });
    const atThreshold = await calculateRideFare(campus, farmgate, now);
    expect(atThreshold).toEqual({
      distanceKm: 5,
      ratePerKm: 10,
      amount: 50,
    });

    // 3.00 km <= 5 km threshold -> uses first tier rate (10)
    mockDrivingRoute.mockResolvedValue({ distanceMeters: 3000, durationSeconds: 500 });
    const belowThreshold = await calculateRideFare(campus, farmgate, now);
    expect(belowThreshold).toEqual({
      distanceKm: 3,
      ratePerKm: 10,
      amount: 30,
    });

    // Backward-compatible legacy row without threshold / second rate falls back cleanly
    mockDrivingRoute.mockResolvedValue({ distanceMeters: 5230, durationSeconds: 900 });
    mockPrisma.fareSetting.findFirst.mockResolvedValue({ ratePerKm: 20 });
    const withAdminRate = await calculateRideFare(campus, farmgate, now);
    expect(withAdminRate).toEqual({
      distanceKm: 5.23,
      ratePerKm: 20,
      amount: 105,
    });

    mockDrivingRoute.mockResolvedValue({ distanceMeters: 200, durationSeconds: 60 });
    expect((await calculateRideFare(campus, farmgate, now)).amount).toBe(10);

    mockDrivingRoute.mockResolvedValue({ distanceMeters: 200000, durationSeconds: 10000 });
    expect((await calculateRideFare(campus, farmgate, now)).amount).toBe(1000);
  });

  it("throws ROUTE_UNAVAILABLE when drivingRoute fails or returns null, preventing submission", async () => {
    mockDrivingRoute.mockResolvedValue(null);
    await expect(calculateRideFare(campus, farmgate, now)).rejects.toMatchObject({
      status: 503,
      code: "ROUTE_UNAVAILABLE",
    });

    mockDrivingRoute.mockRejectedValue(new Error("OSRM down"));
    await expect(calculateRideFare(campus, farmgate, now)).rejects.toMatchObject({
      status: 503,
      code: "ROUTE_UNAVAILABLE",
    });

    expect(await estimateFare(campus, farmgate)).toEqual({
      distanceKm: null,
      ratePerKm: rules.ride.defaultRatePerKm,
      distanceThresholdKm: rules.ride.defaultFareSettings.distanceThresholdKm,
      rateBelowOrEqual: rules.ride.defaultFareSettings.rateBelowOrEqual,
      rateAbove: rules.ride.defaultFareSettings.rateAbove,
      suggested: null,
    });
  });
});

describe("Rider Mode enforcement & fare submission locks", () => {
  it("blocks Passenger request creation when Rider Mode is ON and blocks creation when route fails", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ isVerifiedRider: true, riderActive: true });
    await expect(
      createRideRequest(
        "rider-1",
        { pickup: campus, destination: farmgate, startTime: futureTime, passengerCount: 1, subAreaId: areaId },
        now,
      ),
    ).rejects.toMatchObject({ status: 403, code: "RIDER_MODE_ACTIVE" });

    mockPrisma.user.findUnique.mockResolvedValue({ isVerifiedRider: false, riderActive: false });
    mockDrivingRoute.mockResolvedValue(null);
    await expect(
      createRideRequest(
        "pass-1",
        { pickup: campus, destination: farmgate, startTime: futureTime, passengerCount: 1, subAreaId: areaId },
        now,
      ),
    ).rejects.toMatchObject({ status: 503, code: "ROUTE_UNAVAILABLE" });
  });

  it("blocks Offer creation when route fails and blocks booking an offer while Rider Mode is ON", async () => {
    mockDrivingRoute.mockResolvedValue(null);
    await expect(
      createRideOffer(
        "rider-1",
        { pickup: campus, destination: farmgate, departureTime: futureTime, vehicleId, seats: 2 },
        now,
      ),
    ).rejects.toMatchObject({ status: 503, code: "ROUTE_UNAVAILABLE" });

    mockPrisma.user.findUnique.mockResolvedValue({ isVerifiedRider: true, riderActive: true });
    await expect(bookRideOffer("rider-1", "offer-1", 1, now)).rejects.toMatchObject({
      status: 403,
      code: "RIDER_MODE_ACTIVE",
    });
  });

  it("disables manual fare upgrades permanently with FARE_NOT_EDITABLE", async () => {
    await expect(upgradeRideRequest("pass-1", "req-1", 250, now)).rejects.toMatchObject({
      status: 403,
      code: "FARE_NOT_EDITABLE",
    });
  });
});

describe("Role-based request visibility across lists, details, unified feed, and profiles", () => {
  const sampleReqRow = {
    id: "req-1",
    creatorId: "passenger-a",
    accepterId: null,
    status: "OPEN",
    deletedAt: null,
    startTime: futureTime,
    rideRequest: {
      pickupLat: 23.8103,
      pickupLng: 90.4125,
      destinationLat: 23.7576,
      destinationLng: 90.3899,
      offeredAmount: 78,
      routeDistanceKm: 5.23,
    },
  };

  const sampleOfferRow = {
    id: "offer-1",
    riderId: "rider-a",
    status: "OPEN",
    departureTime: futureTime,
    pickupLat: 23.8103,
    pickupLng: 90.4125,
    destinationLat: 23.7576,
    destinationLng: 90.3899,
    farePerSeat: 78,
    routeDistanceKm: 5.23,
  };

  it("listRides: Rider Mode ON sees only Passenger requests; Rider Mode OFF sees only Rider offers", async () => {
    mockPrisma.activity.findMany.mockResolvedValue([sampleReqRow]);
    mockPrisma.rideOffer.findMany.mockResolvedValue([sampleOfferRow]);

    // Rider Mode ON
    mockPrisma.user.findUnique.mockResolvedValue({ isVerifiedRider: true, riderActive: true });
    const asRider = await listRides("rider-viewer", listQuery.parse({}), now);
    expect(asRider.mode).toBe("RIDER");
    expect(asRider.items.map((i) => i.kind)).toEqual(["REQUEST"]);
    expect(mockPrisma.rideOffer.findMany).not.toHaveBeenCalled();

    vi.clearAllMocks();
    mockBlockedUserIds.mockResolvedValue([]);
    mockPrisma.activity.findMany.mockResolvedValue([sampleReqRow]);
    mockPrisma.rideOffer.findMany.mockResolvedValue([sampleOfferRow]);

    // Rider Mode OFF (Passenger)
    mockPrisma.user.findUnique.mockResolvedValue({ isVerifiedRider: true, riderActive: false });
    const asPassenger = await listRides("pass-viewer", listQuery.parse({}), now);
    expect(asPassenger.mode).toBe("PASSENGER");
    expect(asPassenger.items.map((i) => i.kind)).toEqual(["OFFER"]);
    expect(mockPrisma.activity.findMany).not.toHaveBeenCalled();
  });

  it("getRideRequest: blocks non-participant Passengers, allows Riders, and keeps participants allowed across mode switches", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue(sampleReqRow);

    // Non-participant in Passenger mode -> 404
    mockPrisma.user.findUnique.mockResolvedValue({ isVerifiedRider: false, riderActive: false });
    await expect(getRideRequest("other-passenger", "req-1", now)).rejects.toMatchObject({ status: 404 });

    // Non-participant in Rider Mode ON -> visible
    mockPrisma.user.findUnique.mockResolvedValue({ isVerifiedRider: true, riderActive: true });
    const visibleToRider = await getRideRequest("other-rider", "req-1", now);
    expect(visibleToRider.id).toBe("req-1");

    // Creator even if they later switch Rider Mode ON -> still visible!
    mockPrisma.user.findUnique.mockResolvedValue({ isVerifiedRider: true, riderActive: true });
    const creatorView = await getRideRequest("passenger-a", "req-1", now);
    expect(creatorView.id).toBe("req-1");
  });

  it("getRideOffer: blocks other Riders in Rider Mode ON, allows Passengers, and keeps booked passengers allowed across mode switches", async () => {
    mockPrisma.rideOffer.findUnique.mockResolvedValue(sampleOfferRow);
    mockPrisma.rideBooking.findMany.mockResolvedValue([]);

    // Another user in Rider Mode ON without a booking -> 404
    mockPrisma.user.findUnique.mockResolvedValue({ isVerifiedRider: true, riderActive: true });
    await expect(getRideOffer("other-rider", "offer-1", now)).rejects.toMatchObject({ status: 404 });

    // Same user after switching Rider Mode OFF -> visible
    mockPrisma.user.findUnique.mockResolvedValue({ isVerifiedRider: true, riderActive: false });
    const asPassenger = await getRideOffer("other-rider", "offer-1", now);
    expect(asPassenger.id).toBe("offer-1");

    // User with an existing booking even while Rider Mode ON -> still visible!
    mockPrisma.user.findUnique.mockResolvedValue({ isVerifiedRider: true, riderActive: true });
    mockPrisma.rideBooking.findMany.mockResolvedValue([{ activityId: "book-1", activity: { status: "ACCEPTED", accepterId: "booked-rider" } }]);
    const withBooking = await getRideOffer("booked-rider", "offer-1", now);
    expect(withBooking.myBooking).toMatchObject({ activityId: "book-1" });
  });

  it("listAllOpenRequests & getPublicProfile respect Rider Mode ON/OFF visibility", async () => {
    mockPrisma.activity.findMany.mockResolvedValue([
      {
        id: "req-1",
        creatorId: "passenger-a",
        startTime: futureTime,
        createdAt: now,
        creator: { id: "passenger-a", profile: { fullName: "Pass A" } },
        rideRequest: {
          pickupAddress: "Gate",
          pickupLat: 23.81,
          pickupLng: 90.41,
          destinationAddress: "Farmgate",
          destinationLat: 23.75,
          destinationLng: 90.38,
          offeredAmount: 78,
          notes: null,
          passengerCount: 1,
          subArea: null,
        },
      },
    ]);
    mockPrisma.rideOffer.findMany.mockResolvedValue([]);

    mockPrisma.user.findUnique.mockResolvedValue({ isVerifiedRider: true, riderActive: true });
    const feedRider = await listAllOpenRequests("rider-1", { feature: "ride", page: 1, limit: 20 }, now);
    expect(feedRider.items.map((i) => i.kind)).toEqual(["RIDE_REQUEST"]);
    expect(mockPrisma.rideOffer.findMany).not.toHaveBeenCalled();

    // Public profile: viewer in Rider Mode ON queries another user -> requests queried, offers NOT queried
    vi.clearAllMocks();
    mockIsBlockedBetween.mockResolvedValue(false);
    mockPrisma.user.findUnique
      .mockResolvedValueOnce({
        id: "target-user",
        accountStatus: "ACTIVE",
        studentVerificationStatus: "VERIFIED",
        isVerifiedRider: true,
        riderActive: true,
        createdAt: now,
        university: { name: "Uni", shortName: "U" },
        profile: { fullName: "Target", department: null, batch: null, photoKey: null },
        vehicles: [],
      })
      .mockResolvedValueOnce({ isVerifiedRider: true, riderActive: true });
    mockPrisma.activity.findMany.mockResolvedValue([sampleReqRow]);
    mockPrisma.rideOffer.findMany.mockResolvedValue([]);
    mockPrisma.carpoolPost.findMany.mockResolvedValue([]);

    const profileAsRider = await getPublicProfile("viewer-rider", "target-user", now);
    expect(profileAsRider.openRides).toHaveLength(1);
    expect(profileAsRider.openRides[0].kind).toBe("REQUEST");
    expect(mockPrisma.rideOffer.findMany).not.toHaveBeenCalled();
  });
});
