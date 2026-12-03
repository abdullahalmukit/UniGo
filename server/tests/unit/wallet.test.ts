import { describe, expect, it } from "vitest";
import {
  buildWalletPreview,
  computeRevenueSummary,
  computeSectorFee,
  DEFAULT_WALLET_SETTINGS,
  DEMO_WALLET_STEP,
  getDhakaDayBounds,
  getDhakaMonthBounds,
} from "../../src/modules/wallet/wallet.rules.js";
import {
  adminAdjustUserWalletSchema,
  adminCreateSettlementSchema,
  demoAdjustSchema,
  topupRequestSchema,
  walletTxQuerySchema,
} from "../../src/modules/wallet/wallet.validation.js";

describe("wallet rules across all 4 sectors", () => {
  it("uses 50 BDT as default minimum balance and 20 BDT demo step", () => {
    expect(DEFAULT_WALLET_SETTINGS.minBalance).toBe(50);
    expect(DEMO_WALLET_STEP).toBe(20);
  });

  it("calculates Ride Sharing fee clamped between min (5) and max (15)", () => {
    expect(computeSectorFee("RIDE", { baseAmount: 30 }, DEFAULT_WALLET_SETTINGS)).toBe(5);
    expect(computeSectorFee("RIDE", { baseAmount: 100 }, DEFAULT_WALLET_SETTINGS)).toBe(8);
    expect(computeSectorFee("RIDE", { baseAmount: 300 }, DEFAULT_WALLET_SETTINGS)).toBe(15);
  });

  it("calculates Carpool lock fee (30) and monthly commission (5%)", () => {
    expect(computeSectorFee("CARPOOL", { isCarpoolLock: true }, DEFAULT_WALLET_SETTINGS)).toBe(30);
    expect(computeSectorFee("CARPOOL", { monthlyPrice: 1200 }, DEFAULT_WALLET_SETTINGS)).toBe(60);
  });

  it("calculates Food Delivery fee on delivery charge only (never food price)", () => {
    expect(computeSectorFee("FOOD", { deliveryCharge: 0 }, DEFAULT_WALLET_SETTINGS)).toBe(0);
    expect(computeSectorFee("FOOD", { deliveryCharge: 30 }, DEFAULT_WALLET_SETTINGS)).toBe(5);
    expect(computeSectorFee("FOOD", { deliveryCharge: 80 }, DEFAULT_WALLET_SETTINGS)).toBe(8);
  });

  it("calculates Uni Service fee clamped between min (5) and max (20)", () => {
    expect(computeSectorFee("SERVICE", { baseAmount: 30 }, DEFAULT_WALLET_SETTINGS)).toBe(5);
    expect(computeSectorFee("SERVICE", { baseAmount: 120 }, DEFAULT_WALLET_SETTINGS)).toBe(12);
    expect(computeSectorFee("SERVICE", { baseAmount: 400 }, DEFAULT_WALLET_SETTINGS)).toBe(20);
  });

  it("builds transparent wallet previews for both Taker and Giver", () => {
    const low = buildWalletPreview({
      balance: 40,
      settings: DEFAULT_WALLET_SETTINGS,
      sector: "RIDE",
      role: "TAKER",
      amount: 100,
    });
    expect(low.eligible).toBe(false);
    expect(low.shortfall).toBe(10);
    expect(low.yourFee).toBe(0);
    expect(low.giverFee).toBe(8);

    const giver = buildWalletPreview({
      balance: 120,
      settings: DEFAULT_WALLET_SETTINGS,
      sector: "FOOD",
      role: "GIVER",
      amount: 250,
      deliveryCharge: 60,
    });
    expect(giver.eligible).toBe(true);
    expect(giver.shortfall).toBe(0);
    expect(giver.yourFee).toBe(6);
    expect(giver.projectedBalance).toBe(114);
  });
});

describe("wallet validation", () => {
  it("validates demo adjust action", () => {
    expect(demoAdjustSchema.safeParse({ action: "ADD" }).success).toBe(true);
    expect(demoAdjustSchema.safeParse({ action: "SUBTRACT" }).success).toBe(true);
    expect(demoAdjustSchema.safeParse({ action: "OTHER" }).success).toBe(false);
  });

  it("enforces min 50 BDT and valid MFS method on manual topup", () => {
    expect(
      topupRequestSchema.safeParse({
        method: "BKASH",
        amount: 100,
        senderPhone: "01711111111",
        trxId: "TXN998877",
      }).success,
    ).toBe(true);
    expect(
      topupRequestSchema.safeParse({
        method: "CASH",
        amount: 100,
        senderPhone: "01711111111",
        trxId: "TXN998877",
      }).success,
    ).toBe(false);
    expect(
      topupRequestSchema.safeParse({
        method: "NAGAD",
        amount: 40,
        senderPhone: "01711111111",
        trxId: "TXN998877",
      }).success,
    ).toBe(false);
  });

  it("computes earned revenue and available withdrawal without touching user balances", () => {
    const summary = computeRevenueSummary({
      feeRevenue: 245.5,
      penaltyGross: 40,
      compensationPaid: 20,
      withdrawnTotal: 100,
    });
    expect(summary.totalFeeRevenue).toBe(245.5);
    expect(summary.netPenaltyRevenue).toBe(20);
    expect(summary.totalUniGoIncome).toBe(265.5);
    expect(summary.totalWithdrawn).toBe(100);
    expect(summary.availableToWithdraw).toBe(165.5);

    const overWithdrawn = computeRevenueSummary({
      feeRevenue: 50,
      penaltyGross: 10,
      compensationPaid: 20,
      withdrawnTotal: 80,
    });
    expect(overWithdrawn.netPenaltyRevenue).toBe(0);
    expect(overWithdrawn.availableToWithdraw).toBe(0);
  });

  it("validates admin revenue settlement and manual wallet adjustment inputs", () => {
    expect(
      adminCreateSettlementSchema.safeParse({
        amount: 150,
        method: "BKASH",
        destination: "01711111111",
        reference: "TRX1234",
        note: "Weekly settlement",
      }).success,
    ).toBe(true);
    expect(
      adminCreateSettlementSchema.safeParse({
        amount: 0,
        method: "BANK",
        destination: "12345",
      }).success,
    ).toBe(false);
    expect(
      adminCreateSettlementSchema.safeParse({
        amount: 100,
        method: "CASH",
        destination: "12345",
      }).success,
    ).toBe(false);

    expect(adminAdjustUserWalletSchema.safeParse({ amount: 50, note: "Dispute refund" }).success).toBe(true);
    expect(adminAdjustUserWalletSchema.safeParse({ amount: -20, note: "Correction" }).success).toBe(true);
    expect(adminAdjustUserWalletSchema.safeParse({ amount: 0, note: "No change" }).success).toBe(false);
  });

  it("validates paginated transaction filters and Dhaka date/month bounds", () => {
    expect(walletTxQuerySchema.safeParse({ page: 2, pageSize: 10, month: "2026-12", type: "PLATFORM_FEE" }).success).toBe(true);
    expect(walletTxQuerySchema.safeParse({ date: "2026-12-04", sector: "RIDE" }).success).toBe(true);
    expect(walletTxQuerySchema.safeParse({ date: "04-12-2026" }).success).toBe(false);
    expect(walletTxQuerySchema.safeParse({ month: "2026/12" }).success).toBe(false);

    const day = getDhakaDayBounds("2026-12-04");
    expect(day.end.getTime() - day.start.getTime()).toBe(24 * 60 * 60 * 1000);
    expect(day.start.toISOString()).toBe("2026-12-03T18:00:00.000Z");

    const month = getDhakaMonthBounds("2026-12");
    expect(month.start.toISOString()).toBe("2026-11-30T18:00:00.000Z");
    expect(month.end.toISOString()).toBe("2026-12-31T18:00:00.000Z");
  });
});
