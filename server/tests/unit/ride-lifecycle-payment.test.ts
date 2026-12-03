import { beforeEach, describe, expect, it, vi } from "vitest";
import { rules } from "../../src/config/rules.js";

const { mockPrisma, mockPostTransitionMessage } = vi.hoisted(() => {
  const mockPrisma = {
    activity: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    activityStatusHistory: {
      create: vi.fn(),
    },
    paymentRecord: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  };
  return {
    mockPrisma,
    mockPostTransitionMessage: vi.fn(async () => null),
  };
});

vi.mock("../../src/lib/prisma.js", () => ({
  prisma: mockPrisma,
}));

vi.mock("../../src/modules/chat/chat-system.js", () => ({
  postTransitionMessage: mockPostTransitionMessage,
}));

vi.mock("../../src/modules/activities/timers.js", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../../src/modules/activities/timers.js")>();
  return {
    ...orig,
    replaceActivityTimers: vi.fn(async () => undefined),
  };
});

import { applyTransition } from "../../src/modules/activities/engine.js";
import { timerJobsFor } from "../../src/modules/activities/timers.js";
import { getPayment, markPaymentPaid, setPaymentMethod } from "../../src/modules/payments/payments.service.js";
import { extras } from "../../src/modules/ride/ride.feed.js";

const passengerId = "pass-1";
const riderId = "rider-1";
const activityId = "act-1";
const now = new Date("2026-12-03T12:00:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.activity.updateMany.mockResolvedValue({ count: 1 });
  mockPrisma.activityStatusHistory.create.mockResolvedValue({});
  mockPrisma.paymentRecord.updateMany.mockResolvedValue({ count: 1 });
});

describe("Ride Start, End & Payment Lifecycle", () => {
  const acceptedRide = {
    id: activityId,
    type: "RIDE_REQUEST" as const,
    status: "ACCEPTED" as const,
    subStatus: "RIDE_CONFIRMED" as const,
    creatorId: passengerId,
    accepterId: riderId,
    completionRequestedById: null,
    completionRequestedAt: null,
    startedAt: null,
    completedAt: null,
    startTime: new Date(now.getTime() + 10 * 60 * 1000),
    blocksTime: true,
    conflictGroupId: null,
    deletedAt: null,
  };

  it("allows ONLY the Rider to start the ride and blocks premature/duplicate starts", async () => {
    // Passenger cannot start RIDE_REQUEST
    await expect(applyTransition(mockPrisma as never, acceptedRide, "START", { type: "USER", id: passengerId }, { now })).rejects.toMatchObject({
      status: 403,
      code: "ACTION_NOT_ALLOWED",
    });

    // Passenger cannot start RIDE_BOOKING either (creator is rider, accepter is passenger)
    const acceptedBooking = { ...acceptedRide, type: "RIDE_BOOKING" as const, creatorId: riderId, accepterId: passengerId };
    await expect(applyTransition(mockPrisma as never, acceptedBooking, "START", { type: "USER", id: passengerId }, { now })).rejects.toMatchObject({
      status: 403,
      code: "ACTION_NOT_ALLOWED",
    });

    // Too early (> 30 min before startTime)
    await expect(
      applyTransition(
        mockPrisma as never,
        { ...acceptedRide, startTime: new Date(now.getTime() + 45 * 60 * 1000) },
        "START",
        { type: "USER", id: riderId },
        { now },
      ),
    ).rejects.toMatchObject({ status: 409, code: "START_TOO_EARLY" });

    // Eligible Rider starts ride -> sets startedAt & IN_PROGRESS
    const outcome = await applyTransition(mockPrisma as never, acceptedRide, "START", { type: "USER", id: riderId }, { now });
    expect(outcome?.activity).toMatchObject({ status: "IN_PROGRESS", subStatus: "RIDE_CONFIRMED", startedAt: now });

    // Duplicate START on IN_PROGRESS rejected
    await expect(applyTransition(mockPrisma as never, outcome!.activity, "START", { type: "USER", id: riderId }, { now })).rejects.toMatchObject({
      status: 409,
      code: "INVALID_TRANSITION",
    });

    // Auto-complete timer scheduled from startedAt + rules.ride.autoCompleteAfterStart
    const jobs = timerJobsFor(outcome!.activity, now);
    expect(jobs).toContainEqual(
      expect.objectContaining({
        name: "activity-auto-complete",
        runAt: new Date(now.getTime() + rules.ride.autoCompleteAfterStart),
      }),
    );
  });

  it("keeps payment completely unavailable before start and if cancelled before start", async () => {
    mockPrisma.paymentRecord.findUnique.mockResolvedValue({
      id: "pay-1",
      amount: 120,
      method: null,
      status: "UNPAID",
      paidAt: null,
      payeeId: riderId,
      foodCost: null,
      deliveryCharge: null,
      activity: { type: "RIDE_REQUEST", status: "ACCEPTED", subStatus: "RIDE_CONFIRMED", startedAt: null, creatorId: passengerId, accepterId: riderId },
    });

    const viewBeforeStart = await getPayment(passengerId, activityId);
    expect(viewBeforeStart).toMatchObject({ available: false, canChooseMethod: false, canMarkPaid: false });
    await expect(setPaymentMethod(passengerId, activityId, "CASH")).rejects.toMatchObject({ status: 409, code: "PAYMENT_NOT_DUE" });
    await expect(markPaymentPaid(riderId, activityId, now)).rejects.toMatchObject({ status: 409, code: "PAYMENT_NOT_DUE" });

    // Cancelled before starting -> still unavailable
    mockPrisma.paymentRecord.findUnique.mockResolvedValue({
      id: "pay-1",
      amount: 120,
      method: null,
      status: "UNPAID",
      paidAt: null,
      payeeId: riderId,
      foodCost: null,
      deliveryCharge: null,
      activity: { type: "RIDE_REQUEST", status: "CANCELLED", subStatus: "RIDE_CONFIRMED", startedAt: null, creatorId: passengerId, accepterId: riderId },
    });
    expect(await getPayment(riderId, activityId)).toMatchObject({ available: false, canChooseMethod: false, canMarkPaid: false });
    await expect(markPaymentPaid(riderId, activityId, now)).rejects.toMatchObject({ status: 409, code: "PAYMENT_NOT_DUE" });
  });

  it("unlocks payment after start, blocks duplicates, and blocks End Ride until PAID", async () => {
    const inProgress = { ...acceptedRide, status: "IN_PROGRESS" as const, startedAt: now };

    // Attempting End Ride while UNPAID -> 409 PAYMENT_REQUIRED
    mockPrisma.paymentRecord.findUnique.mockResolvedValue({ status: "UNPAID" });
    await expect(applyTransition(mockPrisma as never, inProgress, "END_RIDE", { type: "USER", id: riderId }, { now })).rejects.toMatchObject({
      status: 409,
      code: "PAYMENT_REQUIRED",
    });

    // Passenger cannot End Ride even when PAID
    mockPrisma.paymentRecord.findUnique.mockResolvedValue({ status: "PAID" });
    await expect(applyTransition(mockPrisma as never, inProgress, "END_RIDE", { type: "USER", id: passengerId }, { now })).rejects.toMatchObject({
      status: 403,
      code: "ACTION_NOT_ALLOWED",
    });

    // Once payment record becomes IN_PROGRESS -> choosing BKASH keeps status UNPAID until Rider confirms
    mockPrisma.paymentRecord.findUnique.mockResolvedValue({
      id: "pay-1",
      amount: 120,
      method: "BKASH",
      status: "UNPAID",
      paidAt: null,
      payeeId: riderId,
      foodCost: null,
      deliveryCharge: null,
      activity: { type: "RIDE_REQUEST", status: "IN_PROGRESS", subStatus: "RIDE_CONFIRMED", startedAt: now, creatorId: passengerId, accepterId: riderId },
    });
    const asPassenger = await getPayment(passengerId, activityId);
    expect(asPassenger).toMatchObject({ available: true, canChooseMethod: true, canMarkPaid: false, status: "UNPAID" });

    // Non-payee cannot mark paid
    await expect(markPaymentPaid(passengerId, activityId, now)).rejects.toMatchObject({ status: 403, code: "NOT_PAYEE" });

    // Duplicate markPaid fails cleanly with PAYMENT_ALREADY_PAID
    mockPrisma.paymentRecord.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(markPaymentPaid(riderId, activityId, now)).rejects.toMatchObject({ status: 409, code: "PAYMENT_ALREADY_PAID" });

    // Rider ends ride after payment confirmed PAID -> COMPLETED
    mockPrisma.paymentRecord.findUnique.mockResolvedValue({ status: "PAID" });
    const ended = await applyTransition(mockPrisma as never, inProgress, "END_RIDE", { type: "USER", id: riderId }, { now });
    expect(ended?.activity).toMatchObject({ status: "COMPLETED", completedAt: now });

    // Duplicate END_RIDE rejected
    await expect(applyTransition(mockPrisma as never, ended!.activity, "END_RIDE", { type: "USER", id: riderId }, { now })).rejects.toMatchObject({
      status: 409,
      code: "INVALID_TRANSITION",
    });
  });

  it("auto-completes timed-out IN_PROGRESS rides without falsely marking UNPAID payments as PAID", async () => {
    const inProgress = { ...acceptedRide, status: "IN_PROGRESS" as const, startedAt: new Date(now.getTime() - rules.ride.autoCompleteAfterStart) };
    mockPrisma.paymentRecord.findUnique.mockResolvedValue({ status: "UNPAID", method: "CASH" });

    const autoDone = await applyTransition(mockPrisma as never, inProgress, "AUTO_COMPLETE", { type: "SYSTEM" }, { now });
    expect(autoDone?.activity).toMatchObject({ status: "COMPLETED", completedAt: now });
    // PaymentRecord was never updated to PAID during AUTO_COMPLETE
    expect(mockPrisma.paymentRecord.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.activityStatusHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorType: "SYSTEM",
          toStatus: "COMPLETED",
          reason: "Auto-completed after timeout; payment remains UNPAID (CASH, unverified)",
        }),
      }),
    );
  });

  it("hides payment summary in Activity feed before ride starts and exposes it after start", () => {
    const record = { amount: 120 as never, method: null, status: "UNPAID" as const, payeeId: riderId };
    expect(
      extras({ status: "ACCEPTED", completedAt: null, paymentRecord: record, reviews: [] }, passengerId, now, { requireStarted: true }).payment,
    ).toBeNull();
    expect(
      extras({ status: "CANCELLED", completedAt: null, paymentRecord: record, reviews: [] }, passengerId, now, { requireStarted: true }).payment,
    ).toBeNull();
    expect(
      extras({ status: "IN_PROGRESS", completedAt: null, paymentRecord: record, reviews: [] }, passengerId, now, { requireStarted: true }).payment,
    ).toMatchObject({ amount: 120, status: "UNPAID", payee: "OTHER" });
  });
});
