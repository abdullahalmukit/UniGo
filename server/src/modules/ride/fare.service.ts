import { rules } from "../../config/rules.js";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../utils/app-error.js";
import { recordAudit } from "../admin/audit-log.js";
import { drivingRoute, resetGeoForTests } from "../geo/geo.service.js";

// Automatic fare calculation: driving distance (Barikoi, or OSRM without a
// Barikoi key) x the active two-tier rate per km (admin-configured, falling back
// to rules.ride.defaultFareSettings when none has been set yet). For a passenger
// request it is the total; for a ride offer the fare per seat. If route
// calculation fails, ride submission is prevented.

export type Point = { lat: number; lng: number };

export type FareTierSettings = {
  distanceThresholdKm: number;
  rateBelowOrEqual: number;
  rateAbove: number;
};

export function resetFareCacheForTests() {
  resetGeoForTests();
}

// Driving distance in km, or null when the route server cannot tell.
export async function routeDistanceKm(from: Point, to: Point): Promise<number | null> {
  try {
    const route = await drivingRoute(from, to, rules.ride.fareEstimate.timeout);
    return route ? Math.round(route.distanceMeters / 10) / 100 : null;
  } catch {
    return null;
  }
}

function rowToFareSettings(row: {
  ratePerKm: unknown;
  distanceThresholdKm?: unknown;
  rateAboveThreshold?: unknown;
}): FareTierSettings {
  const rateBelowOrEqual = Number(row.ratePerKm);
  const distanceThresholdKm =
    row.distanceThresholdKm != null ? Number(row.distanceThresholdKm) : rules.ride.defaultFareSettings.distanceThresholdKm;
  const rateAbove = row.rateAboveThreshold != null ? Number(row.rateAboveThreshold) : rateBelowOrEqual;
  return { distanceThresholdKm, rateBelowOrEqual, rateAbove };
}

// The two-tier fare settings in force now: the newest row whose start has come.
export async function currentFareSettings(now = new Date()): Promise<FareTierSettings | null> {
  const row = await prisma.fareSetting.findFirst({
    where: { effectiveFrom: { lte: now } },
    orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }],
    select: { distanceThresholdKm: true, ratePerKm: true, rateAboveThreshold: true },
  });
  return row ? rowToFareSettings(row) : null;
}

// Backward-compatible helper returning the primary (<= threshold) rate.
export async function currentRatePerKm(now = new Date()) {
  const settings = await currentFareSettings(now);
  return settings ? settings.rateBelowOrEqual : null;
}

export function effectiveRateForDistance(distanceKm: number, settings: FareTierSettings) {
  return distanceKm <= settings.distanceThresholdKm ? settings.rateBelowOrEqual : settings.rateAbove;
}

// Rounded to whole taka and kept inside the allowed amount range.
export function suggestedAmount(distanceKm: number, rateOrSettings: number | FareTierSettings) {
  const { min, max } = rules.ride.amount;
  const rate = typeof rateOrSettings === "number" ? rateOrSettings : effectiveRateForDistance(distanceKm, rateOrSettings);
  return Math.min(max, Math.max(min, Math.round(distanceKm * rate)));
}

export async function estimateFare(from: Point, to: Point) {
  const [distanceKm, configured] = await Promise.all([routeDistanceKm(from, to), currentFareSettings()]);
  const settings = configured ?? rules.ride.defaultFareSettings;
  const ratePerKm = distanceKm !== null ? effectiveRateForDistance(distanceKm, settings) : settings.rateBelowOrEqual;
  return {
    distanceKm,
    ratePerKm,
    distanceThresholdKm: settings.distanceThresholdKm,
    rateBelowOrEqual: settings.rateBelowOrEqual,
    rateAbove: settings.rateAbove,
    suggested: distanceKm !== null ? suggestedAmount(distanceKm, settings) : null,
  };
}

// Authoritative server-side fare calculation for ride creation and updates.
// Fails with ROUTE_UNAVAILABLE when the route service cannot compute a distance.
export async function calculateRideFare(from: Point, to: Point, now = new Date()) {
  const [distanceKm, configured] = await Promise.all([routeDistanceKm(from, to), currentFareSettings(now)]);
  if (distanceKm === null) {
    throw new AppError(503, "ROUTE_UNAVAILABLE", "Could not calculate the driving route between pickup and destination. Please try again.");
  }
  const settings = configured ?? rules.ride.defaultFareSettings;
  const ratePerKm = effectiveRateForDistance(distanceKm, settings);
  return {
    distanceKm,
    ratePerKm,
    amount: suggestedAmount(distanceKm, settings),
  };
}

// --- Fare Settings in the admin panel (Super Admin)

export async function listFareSettings() {
  const rows = await prisma.fareSetting.findMany({ orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }], take: 50 });
  const currentSettings = await currentFareSettings();
  return {
    current: currentSettings ? currentSettings.rateBelowOrEqual : null,
    currentSettings,
    defaultRate: rules.ride.defaultRatePerKm,
    defaultSettings: rules.ride.defaultFareSettings,
    history: rows.map((row) => {
      const parsed = rowToFareSettings(row);
      return {
        id: row.id,
        distanceThresholdKm: parsed.distanceThresholdKm,
        rateBelowOrEqual: parsed.rateBelowOrEqual,
        rateAbove: parsed.rateAbove,
        ratePerKm: parsed.rateBelowOrEqual,
        effectiveFrom: row.effectiveFrom,
      };
    }),
    limits: {
      ...rules.ride.ratePerKm,
      ratePerKm: rules.ride.ratePerKm,
      distanceThresholdKm: rules.ride.distanceThresholdKm,
    },
  };
}

export type FareSettingInput = FareTierSettings | { ratePerKm: number };

// New fare settings apply from now; earlier settings stay as history.
export async function setFareSettings(adminId: string, input: FareSettingInput, ipAddress?: string) {
  await prisma.$transaction(async (tx) => {
    const previous = await tx.fareSetting.findFirst({
      orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }],
      select: { distanceThresholdKm: true, ratePerKm: true, rateAboveThreshold: true },
    });
    const prevParsed = previous ? rowToFareSettings(previous) : null;
    const next: FareTierSettings =
      "ratePerKm" in input
        ? {
            distanceThresholdKm: prevParsed?.distanceThresholdKm ?? rules.ride.defaultFareSettings.distanceThresholdKm,
            rateBelowOrEqual: input.ratePerKm,
            rateAbove: input.ratePerKm,
          }
        : input;

    const created = await tx.fareSetting.create({
      data: {
        distanceThresholdKm: next.distanceThresholdKm,
        ratePerKm: next.rateBelowOrEqual,
        rateAboveThreshold: next.rateAbove,
        effectiveFrom: new Date(),
      },
    });
    await recordAudit(tx, {
      adminId,
      action: "FARE_RATE_SET",
      targetType: "fare_setting",
      targetId: created.id,
      oldValue: prevParsed
        ? {
            distanceThresholdKm: prevParsed.distanceThresholdKm,
            rateBelowOrEqual: prevParsed.rateBelowOrEqual,
            rateAbove: prevParsed.rateAbove,
            ratePerKm: prevParsed.rateBelowOrEqual,
          }
        : { distanceThresholdKm: null, rateBelowOrEqual: null, rateAbove: null, ratePerKm: null },
      newValue: {
        distanceThresholdKm: next.distanceThresholdKm,
        rateBelowOrEqual: next.rateBelowOrEqual,
        rateAbove: next.rateAbove,
        ratePerKm: next.rateBelowOrEqual,
      },
      ipAddress,
    });
  });
  return listFareSettings();
}

// Backward-compatible alias
export async function setRatePerKm(adminId: string, ratePerKm: number, ipAddress?: string) {
  return setFareSettings(adminId, { ratePerKm }, ipAddress);
}
