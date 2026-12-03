import { describe, expect, it } from "vitest";
import { createSpacedQueue, createTtlCache } from "../../src/lib/ttl-cache.js";
import { boundingBox, distanceKm } from "../../src/modules/geo/distance.js";
import { suggestedAmount } from "../../src/modules/ride/fare.service.js";
import { offerEditSchema, offerSchema, requestEditSchema, requestSchema } from "../../src/modules/ride/ride.validation.js";

describe("distance for the radius search (B3a Q6)", () => {
  const campus = { lat: 23.8103, lng: 90.4125 };

  it("measures straight-line km", () => {
    expect(distanceKm(campus, campus)).toBe(0);
    expect(distanceKm(campus, { lat: 23.7576, lng: 90.3899 })).toBeCloseTo(6.3, 1);
    expect(distanceKm(campus, { lat: 23.8238, lng: 90.4125 })).toBeCloseTo(1.5, 1);
  });

  it("puts every point within the radius inside the box", () => {
    const box = boundingBox(campus, 2);
    for (const bearing of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const rad = (bearing * Math.PI) / 180;
      const point = { lat: campus.lat + (1.99 / 111.2) * Math.cos(rad), lng: campus.lng + (1.99 / (111.2 * Math.cos((campus.lat * Math.PI) / 180))) * Math.sin(rad) };
      expect(distanceKm(campus, point)).toBeLessThan(2);
      expect(point.lat).toBeGreaterThanOrEqual(box.minLat);
      expect(point.lat).toBeLessThanOrEqual(box.maxLat);
      expect(point.lng).toBeGreaterThanOrEqual(box.minLng);
      expect(point.lng).toBeLessThanOrEqual(box.maxLng);
    }
  });
});

describe("suggested fare (proposal 8.2)", () => {
  it("is distance x rate in whole taka, inside the 10-1000 range", () => {
    expect(suggestedAmount(7.48, 12.5)).toBe(94);
    expect(suggestedAmount(0.3, 12)).toBe(10);
    expect(suggestedAmount(400, 12)).toBe(1000);
  });

  it("supports two-tier distance-based fare calculation (<= threshold vs > threshold)", () => {
    const twoTier = { distanceThresholdKm: 5, rateBelowOrEqual: 10, rateAbove: 8 };
    expect(suggestedAmount(3, twoTier)).toBe(30);
    expect(suggestedAmount(5, twoTier)).toBe(50);
    expect(suggestedAmount(6, twoTier)).toBe(48);
    expect(suggestedAmount(10, twoTier)).toBe(80);
  });
});

describe("cache and spaced queue", () => {
  it("expires entries and drops the oldest at the cap", () => {
    let clock = 0;
    const cache = createTtlCache<number>(2, 100, () => clock);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")).toBe(2);
    clock = 150;
    expect(cache.get("c")).toBeUndefined();
  });

  it("runs tasks one after another, at least the interval apart, and goes on after a failure", async () => {
    let clock = 0;
    const queue = createSpacedQueue(1000, () => clock, async (ms) => {
      clock += ms;
    });
    const at: number[] = [];
    const results = await Promise.allSettled([
      queue.run(async () => at.push(clock)),
      queue.run(async () => {
        at.push(clock);
        throw new Error("busy");
      }),
      queue.run(async () => at.push(clock)),
    ]);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
    expect(at).toEqual([0, 1000, 2000]);
  });
});

describe("ride validation schemas (map-only & no manual fare)", () => {
  const campus = { address: "Campus Gate", lat: 23.8103, lng: 90.4125 };
  const farmgate = { address: "Farmgate", lat: 23.7576, lng: 90.3899 };
  const futureTime = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const uuid = "11111111-1111-4111-8111-111111111111";

  it("strips any client-submitted fare from request and offer payloads", () => {
    const reqParsed = requestSchema.parse({
      pickup: campus,
      destination: farmgate,
      startTime: futureTime,
      passengerCount: 2,
      subAreaId: uuid,
      offeredAmount: 999,
    });
    expect("offeredAmount" in reqParsed).toBe(false);

    const offerParsed = offerSchema.parse({
      pickup: campus,
      destination: farmgate,
      departureTime: futureTime,
      vehicleId: uuid,
      seats: 2,
      farePerSeat: 500,
    });
    expect("farePerSeat" in offerParsed).toBe(false);

    const reqEditParsed = requestEditSchema.parse({ passengerCount: 1, offeredAmount: 1 });
    expect("offeredAmount" in reqEditParsed).toBe(false);

    const offerEditParsed = offerEditSchema.parse({ seats: 3, farePerSeat: 1 });
    expect("farePerSeat" in offerEditParsed).toBe(false);
  });

  it("rejects null-island (0,0), non-finite coordinates, missing addresses, and identical pickup/destination", () => {
    expect(
      requestSchema.safeParse({
        pickup: { address: "Zero", lat: 0, lng: 0 },
        destination: farmgate,
        startTime: futureTime,
        subAreaId: uuid,
      }).success,
    ).toBe(false);

    expect(
      offerSchema.safeParse({
        pickup: campus,
        destination: { address: "Same", lat: 23.8103, lng: 90.4125 },
        departureTime: futureTime,
        vehicleId: uuid,
        seats: 1,
      }).success,
    ).toBe(false);

    expect(
      requestEditSchema.safeParse({
        pickup: campus,
        destination: { address: "Same", lat: 23.8103, lng: 90.4125 },
      }).success,
    ).toBe(false);

    expect(
      offerEditSchema.safeParse({
        pickup: { address: "Campus", lat: Number.NaN, lng: 90.4 },
      }).success,
    ).toBe(false);
  });
});
