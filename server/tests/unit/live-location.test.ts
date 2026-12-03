import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../../src/utils/app-error.js";

const mockFindFirst = vi.hoisted(() => vi.fn());
const mockIsBlocked = vi.hoisted(() => vi.fn());

vi.mock("../../src/lib/prisma.js", () => ({
  prisma: { activity: { findFirst: mockFindFirst } },
}));

vi.mock("../../src/modules/users/blocks.service.js", () => ({
  isBlockedBetween: mockIsBlocked,
}));

import { liveLocationPeer } from "../../src/modules/geo/live-location.js";

describe("liveLocationPeer (Rider-only, IN_PROGRESS-only authorization)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsBlocked.mockResolvedValue(false);
  });

  it("refuses ACCEPTED rides (must wait until ride starts)", async () => {
    mockFindFirst.mockResolvedValue({ type: "RIDE_REQUEST", status: "ACCEPTED", creatorId: "p1", accepterId: "r1" });
    await expect(liveLocationPeer("r1", "a1")).rejects.toMatchObject({ status: 409, code: "LIVE_LOCATION_NOT_AVAILABLE" });
  });

  it("allows the Rider on an IN_PROGRESS RIDE_REQUEST and returns the Passenger peer", async () => {
    mockFindFirst.mockResolvedValue({ type: "RIDE_REQUEST", status: "IN_PROGRESS", creatorId: "passenger-1", accepterId: "rider-1" });
    await expect(liveLocationPeer("rider-1", "req-1")).resolves.toBe("passenger-1");
  });

  it("refuses the Passenger on an IN_PROGRESS RIDE_REQUEST with ACTION_NOT_ALLOWED", async () => {
    mockFindFirst.mockResolvedValue({ type: "RIDE_REQUEST", status: "IN_PROGRESS", creatorId: "passenger-1", accepterId: "rider-1" });
    await expect(liveLocationPeer("passenger-1", "req-1")).rejects.toMatchObject({ status: 403, code: "ACTION_NOT_ALLOWED" });
  });

  it("allows the Rider (creatorId) on an IN_PROGRESS RIDE_BOOKING and refuses the Passenger (accepterId)", async () => {
    mockFindFirst.mockResolvedValue({ type: "RIDE_BOOKING", status: "IN_PROGRESS", creatorId: "rider-1", accepterId: "passenger-1" });
    await expect(liveLocationPeer("rider-1", "book-1")).resolves.toBe("passenger-1");
    await expect(liveLocationPeer("passenger-1", "book-1")).rejects.toMatchObject({ status: 403, code: "ACTION_NOT_ALLOWED" });
  });

  it("refuses COMPLETED, CANCELLED, and non-ride activities", async () => {
    mockFindFirst.mockResolvedValue({ type: "RIDE_REQUEST", status: "COMPLETED", creatorId: "p1", accepterId: "r1" });
    await expect(liveLocationPeer("r1", "a1")).rejects.toMatchObject({ status: 409, code: "LIVE_LOCATION_NOT_AVAILABLE" });

    mockFindFirst.mockResolvedValue({ type: "RIDE_REQUEST", status: "CANCELLED", creatorId: "p1", accepterId: "r1" });
    await expect(liveLocationPeer("r1", "a1")).rejects.toMatchObject({ status: 409, code: "LIVE_LOCATION_NOT_AVAILABLE" });

    mockFindFirst.mockResolvedValue({ type: "FOOD", status: "IN_PROGRESS", creatorId: "p1", accepterId: "r1" });
    await expect(liveLocationPeer("r1", "a1")).rejects.toMatchObject({ status: 409, code: "LIVE_LOCATION_NOT_AVAILABLE" });
  });

  it("refuses non-participants with NOT_FOUND and blocked users with NOT_AVAILABLE", async () => {
    mockFindFirst.mockResolvedValue({ type: "RIDE_REQUEST", status: "IN_PROGRESS", creatorId: "p1", accepterId: "r1" });
    await expect(liveLocationPeer("stranger", "a1")).rejects.toBeInstanceOf(AppError);
    await expect(liveLocationPeer("stranger", "a1")).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

    mockIsBlocked.mockResolvedValue(true);
    await expect(liveLocationPeer("r1", "a1")).rejects.toMatchObject({ status: 409, code: "NOT_AVAILABLE" });
  });
});
