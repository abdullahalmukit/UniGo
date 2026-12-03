import { rules } from "../../config/rules.js";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../utils/app-error.js";
import { recordAudit } from "../admin/audit-log.js";
import { drivingRoute, resetGeoForTests } from "../geo/geo.service.js";

// Automatic fare calculation: driving distance (Barikoi, or OSRM without a
// Barikoi key) x the active rate per km (admin-configured, falling back to
// rules.ride.defaultRatePerKm when none has been set yet). For a passenger
// request it is the total; for a ride offer the fare per seat. If route
// calculation fails, ride submission is prevented.

export type Point = { lat: number; lng: number };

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

// The rate in force now: the newest one whose start has come.
export async function currentRatePerKm(now = new Date()) {
  const row = await prisma.fareSetting.findFirst({
    where: { effectiveFrom: { lte: now } },
    orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }],
    select: { ratePerKm: true },
  });
  return row ? Number(row.ratePerKm) : null;
}

// Rounded to whole taka and kept inside the allowed amount range.
export function suggestedAmount(distanceKm: number, ratePerKm: number) {
  const { min, max } = rules.ride.amount;
  return Math.min(max, Math.max(min, Math.round(distanceKm * ratePerKm)));
}

export async function estimateFare(from: Point, to: Point) {
  const [distanceKm, configuredRate] = await Promise.all([routeDistanceKm(from, to), currentRatePerKm()]);
  const ratePerKm = configuredRate ?? rules.ride.defaultRatePerKm;
  return {
    distanceKm,
    ratePerKm,
    suggested: distanceKm !== null ? suggestedAmount(distanceKm, ratePerKm) : null,
  };
}

// Authoritative server-side fare calculation for ride creation and updates.
// Fails with ROUTE_UNAVAILABLE when the route service cannot compute a distance.
export async function calculateRideFare(from: Point, to: Point, now = new Date()) {
  const [distanceKm, configuredRate] = await Promise.all([routeDistanceKm(from, to), currentRatePerKm(now)]);
  if (distanceKm === null) {
    throw new AppError(503, "ROUTE_UNAVAILABLE", "Could not calculate the driving route between pickup and destination. Please try again.");
  }
  const ratePerKm = configuredRate ?? rules.ride.defaultRatePerKm;
  return {
    distanceKm,
    ratePerKm,
    amount: suggestedAmount(distanceKm, ratePerKm),
  };
}

// --- Fare Settings in the admin panel (Super Admin)

export async function listFareSettings() {
  const rows = await prisma.fareSetting.findMany({ orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }], take: 50 });
  return {
    current: await currentRatePerKm(),
    defaultRate: rules.ride.defaultRatePerKm,
    history: rows.map((row) => ({ id: row.id, ratePerKm: Number(row.ratePerKm), effectiveFrom: row.effectiveFrom })),
    limits: rules.ride.ratePerKm,
  };
}

// A new rate applies from now; earlier rates stay as history.
export async function setRatePerKm(adminId: string, ratePerKm: number, ipAddress?: string) {
  await prisma.$transaction(async (tx) => {
    const previous = await tx.fareSetting.findFirst({ orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }], select: { ratePerKm: true } });
    const created = await tx.fareSetting.create({ data: { ratePerKm, effectiveFrom: new Date() } });
    await recordAudit(tx, {
      adminId,
      action: "FARE_RATE_SET",
      targetType: "fare_setting",
      targetId: created.id,
      oldValue: { ratePerKm: previous ? Number(previous.ratePerKm) : null },
      newValue: { ratePerKm },
      ipAddress,
    });
  });
  return listFareSettings();
}
