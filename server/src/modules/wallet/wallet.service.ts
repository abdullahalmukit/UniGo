import { Prisma, type SettlementMethod, type WalletTopupStatus, type WalletTxType } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../utils/app-error.js";
import { dhakaDateString, dhakaWallTime, startOfDhakaDay } from "../../utils/time.js";
import { recordAudit } from "../admin/audit-log.js";
import type { EngineActivity } from "../activities/engine.js";
import type { Tx } from "../activities/transaction.js";
import {
  buildWalletPreview,
  computeRevenueSummary,
  computeSectorFee,
  DEFAULT_WALLET_SETTINGS,
  DEMO_WALLET_STEP,
  getDhakaDayBounds,
  getDhakaMonthBounds,
  roundTaka,
  type WalletRole,
  type WalletSector,
  type WalletSettingsValues,
} from "./wallet.rules.js";

type Db = Tx | typeof prisma;

const decimal = (value: number) => new Prisma.Decimal(roundTaka(value).toFixed(2));

function mapSettings(row: {
  minBalance: Prisma.Decimal;
  rideFeePercent: Prisma.Decimal;
  rideFeeMin: Prisma.Decimal;
  rideFeeMax: Prisma.Decimal;
  carpoolLockFee: Prisma.Decimal;
  carpoolMonthlyPercent: Prisma.Decimal;
  foodFeePercent: Prisma.Decimal;
  foodFeeMin: Prisma.Decimal;
  serviceFeePercent: Prisma.Decimal;
  serviceFeeMin: Prisma.Decimal;
  serviceFeeMax: Prisma.Decimal;
  lateCancelPenalty: Prisma.Decimal;
  lateCancelUserShare: Prisma.Decimal;
  demoEnabled: boolean;
}): WalletSettingsValues {
  return {
    minBalance: Number(row.minBalance),
    rideFeePercent: Number(row.rideFeePercent),
    rideFeeMin: Number(row.rideFeeMin),
    rideFeeMax: Number(row.rideFeeMax),
    carpoolLockFee: Number(row.carpoolLockFee),
    carpoolMonthlyPercent: Number(row.carpoolMonthlyPercent),
    foodFeePercent: Number(row.foodFeePercent),
    foodFeeMin: Number(row.foodFeeMin),
    serviceFeePercent: Number(row.serviceFeePercent),
    serviceFeeMin: Number(row.serviceFeeMin),
    serviceFeeMax: Number(row.serviceFeeMax),
    lateCancelPenalty: Number(row.lateCancelPenalty),
    lateCancelUserShare: Number(row.lateCancelUserShare),
    demoEnabled: row.demoEnabled,
  };
}

export async function getWalletSettings(db: Db = prisma): Promise<WalletSettingsValues> {
  const row = await db.walletSetting.findFirst({ orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  return row ? mapSettings(row) : DEFAULT_WALLET_SETTINGS;
}

// Ensures a wallet row exists and locks it for update inside a transaction.
export async function ensureLockedWallet(tx: Tx, userId: string) {
  await tx.wallet.upsert({
    where: { userId },
    update: {},
    create: { userId, balance: decimal(0) },
  });
  await tx.$queryRaw`SELECT id FROM wallets WHERE user_id = ${userId} FOR UPDATE`;
  return tx.wallet.findUniqueOrThrow({ where: { userId } });
}

export async function ensureWalletRead(userId: string) {
  return prisma.wallet.upsert({
    where: { userId },
    update: {},
    create: { userId, balance: decimal(0) },
  });
}

// Enforces minimum ৳50 balance across Ride, Carpool, Food & Uni Service.
export async function assertMinimumWalletBalance(
  tx: Tx,
  userIds: readonly string[],
  actorUserId: string,
) {
  const settings = await getWalletSettings(tx);
  const minRequired = settings.minBalance;
  if (minRequired <= 0) return settings;

  const uniqueIds = [...new Set(userIds)].sort();
  for (const uid of uniqueIds) {
    const wallet = await ensureLockedWallet(tx, uid);
    const balance = Number(wallet.balance);
    if (balance < minRequired) {
      const isOwn = uid === actorUserId;
      const shortfall = roundTaka(minRequired - balance);
      const message = isOwn
        ? `Minimum ৳${minRequired} wallet balance is required (you have ৳${balance}). Recharge ৳${shortfall}+ to continue.`
        : `The other participant's wallet balance is below the ৳${minRequired} minimum right now.`;
      throw new AppError(402, "INSUFFICIENT_WALLET_BALANCE", message, {
        data: { minRequired, currentBalance: balance, shortfall, isOwnWallet: isOwn },
      });
    }
  }
  return settings;
}

export async function applyWalletDelta(
  tx: Tx,
  input: {
    userId: string;
    type: WalletTxType;
    delta: number;
    activityId?: string | null;
    sector?: WalletSector | null;
    note?: string | null;
  },
) {
  const wallet = await ensureLockedWallet(tx, input.userId);
  const before = Number(wallet.balance);
  const delta = roundTaka(input.delta);
  const after = roundTaka(before + delta);

  const isTopup = input.type === "TOPUP" || input.type === "DEMO_ADD";
  const isFee = input.type === "PLATFORM_FEE" || input.type === "PENALTY";

  await tx.wallet.update({
    where: { id: wallet.id },
    data: {
      balance: decimal(after),
      ...(isTopup && delta > 0 && { totalRecharged: { increment: decimal(delta) } }),
      ...(isFee && delta < 0 && { totalFeesPaid: { increment: decimal(Math.abs(delta)) } }),
    },
  });

  const txRow = await tx.walletTransaction.create({
    data: {
      walletId: wallet.id,
      userId: input.userId,
      type: input.type,
      amount: decimal(delta),
      balanceBefore: decimal(before),
      balanceAfter: decimal(after),
      activityId: input.activityId ?? null,
      sector: input.sector ?? null,
      note: input.note ?? null,
    },
  });

  return { wallet: { balance: after }, transaction: txRow };
}

export async function getMyWallet(userId: string) {
  const [wallet, settings, transactions, topups] = await Promise.all([
    ensureWalletRead(userId),
    getWalletSettings(),
    prisma.walletTransaction.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.walletTopupRequest.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 15,
    }),
  ]);

  const balance = Number(wallet.balance);
  const minRequired = settings.minBalance;
  return {
    balance,
    minRequired,
    eligible: balance >= minRequired,
    shortfall: Math.max(0, roundTaka(minRequired - balance)),
    totalRecharged: Number(wallet.totalRecharged),
    totalFeesPaid: Number(wallet.totalFeesPaid),
    demoEnabled: settings.demoEnabled,
    settings,
    transactions: transactions.map((t) => ({
      id: t.id,
      type: t.type,
      amount: Number(t.amount),
      balanceBefore: Number(t.balanceBefore),
      balanceAfter: Number(t.balanceAfter),
      activityId: t.activityId,
      sector: t.sector,
      note: t.note,
      createdAt: t.createdAt,
    })),
    topupRequests: topups.map((r) => ({
      id: r.id,
      method: r.method,
      amount: Number(r.amount),
      senderPhone: r.senderPhone,
      trxId: r.trxId,
      status: r.status,
      rejectReason: r.rejectReason,
      createdAt: r.createdAt,
      reviewedAt: r.reviewedAt,
    })),
  };
}

export async function getWalletActionPreview(
  userId: string,
  input: { sector: WalletSector; role: WalletRole; amount: number; deliveryCharge?: number; monthlyPrice?: number },
) {
  const [wallet, settings] = await Promise.all([ensureWalletRead(userId), getWalletSettings()]);
  return buildWalletPreview({
    balance: Number(wallet.balance),
    settings,
    sector: input.sector,
    role: input.role,
    amount: input.amount,
    deliveryCharge: input.deliveryCharge,
    monthlyPrice: input.monthlyPrice,
  });
}

// Demo +20 / -20 adjustment buttons for testing and live showcase.
export async function demoAdjustWallet(userId: string, action: "ADD" | "SUBTRACT") {
  const settings = await getWalletSettings();
  if (!settings.demoEnabled) {
    throw new AppError(403, "DEMO_DISABLED", "Demo wallet buttons are disabled by admin");
  }

  await prisma.$transaction(async (tx) => {
    const wallet = await ensureLockedWallet(tx, userId);
    const current = Number(wallet.balance);
    if (action === "SUBTRACT" && current <= 0) {
      throw new AppError(400, "WALLET_EMPTY", "Wallet balance is already ৳0");
    }
    const delta = action === "ADD" ? DEMO_WALLET_STEP : -Math.min(DEMO_WALLET_STEP, current);
    await applyWalletDelta(tx, {
      userId,
      type: action === "ADD" ? "DEMO_ADD" : "DEMO_SUBTRACT",
      delta,
      note: action === "ADD" ? `Demo +৳${DEMO_WALLET_STEP} top-up` : `Demo -৳${Math.abs(delta)} deduct`,
    });
  });

  return getMyWallet(userId);
}

export type WalletTxFilterInput = {
  page: number;
  pageSize: number;
  date?: string;
  month?: string;
  type?: WalletTxType | "";
  sector?: WalletSector | "";
};

function buildWalletTxWhere(filter: WalletTxFilterInput, userId?: string): Prisma.WalletTransactionWhereInput {
  const where: Prisma.WalletTransactionWhereInput = {};
  if (userId) where.userId = userId;
  if (filter.type) where.type = filter.type;
  if (filter.sector) where.sector = filter.sector;

  if (filter.date) {
    const { start, end } = getDhakaDayBounds(filter.date);
    where.createdAt = { gte: start, lt: end };
  } else if (filter.month) {
    const { start, end } = getDhakaMonthBounds(filter.month);
    where.createdAt = { gte: start, lt: end };
  }
  return where;
}

async function queryWalletTransactions(where: Prisma.WalletTransactionWhereInput, page: number, pageSize: number, includeUser: boolean) {
  const [total, items, creditAgg, debitAgg] = await Promise.all([
    prisma.walletTransaction.count({ where }),
    prisma.walletTransaction.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      ...(includeUser
        ? { include: { user: { select: { email: true, profile: { select: { fullName: true } } } } } }
        : {}),
    }),
    prisma.walletTransaction.aggregate({ where: { ...where, amount: { gt: 0 } }, _sum: { amount: true } }),
    prisma.walletTransaction.aggregate({ where: { ...where, amount: { lt: 0 } }, _sum: { amount: true } }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return {
    items: items.map((t) => {
      const userObj = "user" in t ? (t as { user?: { email: string; profile: { fullName: string } | null } }).user : undefined;
      return {
        id: t.id,
        userId: t.userId,
        ...(userObj ? { userName: userObj.profile?.fullName ?? userObj.email } : {}),
        type: t.type,
        amount: Number(t.amount),
        balanceBefore: Number(t.balanceBefore),
        balanceAfter: Number(t.balanceAfter),
        activityId: t.activityId,
        sector: t.sector,
        note: t.note,
        createdAt: t.createdAt,
      };
    }),
    total,
    page,
    pageSize,
    totalPages,
    hasMore: page < totalPages,
    summary: {
      totalCredits: roundTaka(Number(creditAgg._sum.amount ?? 0)),
      totalDebits: roundTaka(Math.abs(Number(debitAgg._sum.amount ?? 0))),
    },
  };
}

export async function listMyWalletTransactions(userId: string, filter: WalletTxFilterInput) {
  return queryWalletTransactions(buildWalletTxWhere(filter, userId), filter.page, filter.pageSize, false);
}

export async function adminListWalletTransactions(filter: WalletTxFilterInput) {
  return queryWalletTransactions(buildWalletTxWhere(filter), filter.page, filter.pageSize, true);
}

export async function submitTopupRequest(
  userId: string,
  input: { method: "BKASH" | "NAGAD"; amount: number; senderPhone: string; trxId: string },
) {
  const trxId = input.trxId.trim().toUpperCase();
  const existing = await prisma.walletTopupRequest.findUnique({ where: { trxId }, select: { id: true } });
  if (existing) {
    throw new AppError(409, "DUPLICATE_TRX_ID", "This transaction ID has already been submitted", {
      fields: { trxId: ["This transaction ID has already been submitted"] },
    });
  }

  const created = await prisma.walletTopupRequest.create({
    data: {
      userId,
      method: input.method,
      amount: decimal(input.amount),
      senderPhone: input.senderPhone.trim(),
      trxId,
    },
  });

  return {
    id: created.id,
    method: created.method,
    amount: Number(created.amount),
    senderPhone: created.senderPhone,
    trxId: created.trxId,
    status: created.status,
    createdAt: created.createdAt,
  };
}

// Deducts UniGo platform fee on activity completion (idempotent per activity).
export async function settleCompletedActivity(tx: Tx, activity: EngineActivity) {
  if (activity.type === "CARPOOL_SESSION" || activity.type === "CARPOOL_BOOKING") {
    // Carpool collects lock fee on contract activation & monthly fee on monthly payment generation.
    return;
  }

  const already = await tx.walletTransaction.findFirst({
    where: { activityId: activity.id, type: "PLATFORM_FEE" },
    select: { id: true },
  });
  if (already) return;

  const settings = await getWalletSettings(tx);

  if (activity.type === "RIDE_REQUEST" || activity.type === "RIDE_BOOKING") {
    const payment = await tx.paymentRecord.findUnique({
      where: { activityId: activity.id },
      select: { amount: true, payeeId: true },
    });
    const riderId = payment?.payeeId ?? (activity.type === "RIDE_BOOKING" ? activity.creatorId : activity.accepterId);
    if (!riderId) return;
    const fee = computeSectorFee("RIDE", { baseAmount: Number(payment?.amount ?? 0) }, settings);
    if (fee <= 0) return;
    await applyWalletDelta(tx, {
      userId: riderId,
      type: "PLATFORM_FEE",
      delta: -fee,
      activityId: activity.id,
      sector: "RIDE",
      note: `Ride platform fee (${settings.rideFeePercent}%)`,
    });
    return;
  }

  if (activity.type === "FOOD") {
    const food = await tx.foodRequest.findUnique({
      where: { activityId: activity.id },
      select: { deliveryServiceAmount: true },
    });
    const payment = await tx.paymentRecord.findUnique({
      where: { activityId: activity.id },
      select: { deliveryCharge: true, payeeId: true },
    });
    const giverId = payment?.payeeId ?? activity.accepterId;
    if (!giverId) return;
    const deliveryCharge = Number(payment?.deliveryCharge ?? food?.deliveryServiceAmount ?? 0);
    const fee = computeSectorFee("FOOD", { deliveryCharge }, settings);
    if (fee <= 0) return;
    await applyWalletDelta(tx, {
      userId: giverId,
      type: "PLATFORM_FEE",
      delta: -fee,
      activityId: activity.id,
      sector: "FOOD",
      note: `Food delivery platform fee (${settings.foodFeePercent}% of ৳${deliveryCharge})`,
    });
    return;
  }

  if (activity.type === "SERVICE") {
    const service = await tx.serviceRequest.findUnique({
      where: { activityId: activity.id },
      select: { offeredAmount: true },
    });
    const giverId = activity.accepterId;
    if (!giverId) return;
    const fee = computeSectorFee("SERVICE", { baseAmount: Number(service?.offeredAmount ?? 0) }, settings);
    if (fee <= 0) return;
    await applyWalletDelta(tx, {
      userId: giverId,
      type: "PLATFORM_FEE",
      delta: -fee,
      activityId: activity.id,
      sector: "SERVICE",
      note: `Uni Service platform fee (${settings.serviceFeePercent}%)`,
    });
  }
}

export async function settleCarpoolContractLock(tx: Tx, activityId: string, passengerId: string) {
  const already = await tx.walletTransaction.findFirst({
    where: { activityId, userId: passengerId, type: "PLATFORM_FEE" },
    select: { id: true },
  });
  if (already) return;
  const settings = await getWalletSettings(tx);
  const fee = computeSectorFee("CARPOOL", { isCarpoolLock: true }, settings);
  if (fee <= 0) return;
  await applyWalletDelta(tx, {
    userId: passengerId,
    type: "PLATFORM_FEE",
    delta: -fee,
    activityId,
    sector: "CARPOOL",
    note: "Carpool seat lock fee",
  });
}

export async function settleCarpoolMonthlyFee(
  tx: Tx,
  input: { contractId: string; bookingActivityId: string; riderId: string; monthlyPrice: number; monthNumber: number },
) {
  const note = `Carpool month ${input.monthNumber} fee (contract ${input.contractId.slice(0, 8)})`;
  const already = await tx.walletTransaction.findFirst({
    where: { activityId: input.bookingActivityId, userId: input.riderId, type: "PLATFORM_FEE", note },
    select: { id: true },
  });
  if (already) return;
  const settings = await getWalletSettings(tx);
  const fee = computeSectorFee("CARPOOL", { monthlyPrice: input.monthlyPrice }, settings);
  if (fee <= 0) return;
  await applyWalletDelta(tx, {
    userId: input.riderId,
    type: "PLATFORM_FEE",
    delta: -fee,
    activityId: input.bookingActivityId,
    sector: "CARPOOL",
    note,
  });
}

export async function settleLateCancellationPenalty(tx: Tx, activity: EngineActivity, actorId: string) {
  const already = await tx.walletTransaction.findFirst({
    where: { activityId: activity.id, type: "PENALTY" },
    select: { id: true },
  });
  if (already) return;

  const settings = await getWalletSettings(tx);
  const penalty = roundTaka(settings.lateCancelPenalty);
  if (penalty <= 0) return;

  const sector: WalletSector =
    activity.type === "FOOD"
      ? "FOOD"
      : activity.type === "SERVICE"
        ? "SERVICE"
        : activity.type.startsWith("CARPOOL")
          ? "CARPOOL"
          : "RIDE";

  await applyWalletDelta(tx, {
    userId: actorId,
    type: "PENALTY",
    delta: -penalty,
    activityId: activity.id,
    sector,
    note: "Late cancellation penalty",
  });

  const otherId = actorId === activity.creatorId ? activity.accepterId : activity.creatorId;
  const share = Math.min(penalty, roundTaka(settings.lateCancelUserShare));
  if (otherId && share > 0) {
    await applyWalletDelta(tx, {
      userId: otherId,
      type: "COMPENSATION",
      delta: share,
      activityId: activity.id,
      sector,
      note: "Late cancellation compensation",
    });
  }
}

// ---- Admin functions ----------------------------------------------------------

async function computeRevenueTotals(db: Db, since?: Date) {
  const createdFilter = since ? { createdAt: { gte: since } } : {};
  const [feeAgg, penaltyAgg, compensationAgg, settlementAgg] = await Promise.all([
    db.walletTransaction.aggregate({ where: { type: "PLATFORM_FEE", ...createdFilter }, _sum: { amount: true } }),
    db.walletTransaction.aggregate({ where: { type: "PENALTY", ...createdFilter }, _sum: { amount: true } }),
    db.walletTransaction.aggregate({ where: { type: "COMPENSATION", ...createdFilter }, _sum: { amount: true } }),
    since
      ? Promise.resolve({ _sum: { amount: null } })
      : db.platformRevenueSettlement.aggregate({ _sum: { amount: true } }),
  ]);

  return computeRevenueSummary({
    feeRevenue: Math.abs(Number(feeAgg._sum.amount ?? 0)),
    penaltyGross: Math.abs(Number(penaltyAgg._sum.amount ?? 0)),
    compensationPaid: Number(compensationAgg._sum.amount ?? 0),
    withdrawnTotal: Number(settlementAgg._sum.amount ?? 0),
  });
}

export async function adminWalletOverview(now = new Date()) {
  const todayStart = startOfDhakaDay(now);
  const monthStart = dhakaWallTime(`${dhakaDateString(now).slice(0, 7)}-01`, 0, 0);

  const [
    settings,
    walletAgg,
    pendingTopups,
    feeBySector,
    allTimeRevenue,
    todayRevenue,
    monthRevenue,
    realTopupAgg,
    demoAddAgg,
    demoSubAgg,
    recentSettlements,
    recentTx,
  ] = await Promise.all([
    getWalletSettings(),
    prisma.wallet.aggregate({ _sum: { balance: true, totalRecharged: true, totalFeesPaid: true }, _count: true }),
    prisma.walletTopupRequest.count({ where: { status: "PENDING" } }),
    prisma.walletTransaction.groupBy({
      by: ["sector"],
      where: { type: "PLATFORM_FEE" },
      _sum: { amount: true },
      _count: true,
    }),
    computeRevenueTotals(prisma),
    computeRevenueTotals(prisma, todayStart),
    computeRevenueTotals(prisma, monthStart),
    prisma.walletTransaction.aggregate({ where: { type: "TOPUP" }, _sum: { amount: true } }),
    prisma.walletTransaction.aggregate({ where: { type: "DEMO_ADD" }, _sum: { amount: true } }),
    prisma.walletTransaction.aggregate({ where: { type: "DEMO_SUBTRACT" }, _sum: { amount: true } }),
    prisma.platformRevenueSettlement.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { settledBy: { select: { email: true, profile: { select: { fullName: true } } } } },
    }),
    prisma.walletTransaction.findMany({
      orderBy: { createdAt: "desc" },
      take: 25,
      include: { user: { select: { email: true, profile: { select: { fullName: true } } } } },
    }),
  ]);

  const sectorTotals: Record<string, { revenue: number; count: number }> = {
    RIDE: { revenue: 0, count: 0 },
    CARPOOL: { revenue: 0, count: 0 },
    FOOD: { revenue: 0, count: 0 },
    SERVICE: { revenue: 0, count: 0 },
  };
  for (const row of feeBySector) {
    const rev = Math.abs(Number(row._sum.amount ?? 0));
    if (row.sector && sectorTotals[row.sector]) {
      sectorTotals[row.sector] = { revenue: rev, count: row._count };
    }
  }

  const realTopupsTotal = roundTaka(Number(realTopupAgg._sum.amount ?? 0));
  const demoCreditsNet = roundTaka(Number(demoAddAgg._sum.amount ?? 0) + Number(demoSubAgg._sum.amount ?? 0));

  return {
    settings,
    stats: {
      walletsCount: walletAgg._count,
      totalUserBalances: Number(walletAgg._sum.balance ?? 0),
      totalRecharged: Number(walletAgg._sum.totalRecharged ?? 0),
      realTopupsTotal,
      demoCreditsNet,
      pendingTopups,
      totalFeeRevenue: allTimeRevenue.totalFeeRevenue,
      netPenaltyRevenue: allTimeRevenue.netPenaltyRevenue,
      totalUniGoIncome: allTimeRevenue.totalUniGoIncome,
      todayIncome: todayRevenue.totalUniGoIncome,
      monthIncome: monthRevenue.totalUniGoIncome,
      totalWithdrawn: allTimeRevenue.totalWithdrawn,
      availableToWithdraw: allTimeRevenue.availableToWithdraw,
    },
    sectorTotals,
    recentSettlements: recentSettlements.map((s) => ({
      id: s.id,
      amount: Number(s.amount),
      method: s.method,
      destination: s.destination,
      reference: s.reference,
      note: s.note,
      settledByName: s.settledBy.profile?.fullName ?? s.settledBy.email,
      createdAt: s.createdAt,
    })),
    recentTransactions: recentTx.map((t) => ({
      id: t.id,
      userId: t.userId,
      userName: t.user.profile?.fullName ?? t.user.email,
      type: t.type,
      amount: Number(t.amount),
      sector: t.sector,
      note: t.note,
      createdAt: t.createdAt,
    })),
  };
}

export async function adminListTopups(status?: WalletTopupStatus, page = 1) {
  const pageSize = 20;
  const where = status ? { status } : {};
  const [total, items] = await Promise.all([
    prisma.walletTopupRequest.count({ where }),
    prisma.walletTopupRequest.findMany({
      where,
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        user: { select: { id: true, email: true, phone: true, profile: { select: { fullName: true } } } },
      },
    }),
  ]);
  return {
    items: items.map((r) => ({
      id: r.id,
      userId: r.userId,
      userName: r.user.profile?.fullName ?? r.user.email,
      userEmail: r.user.email,
      userPhone: r.user.phone,
      method: r.method,
      amount: Number(r.amount),
      senderPhone: r.senderPhone,
      trxId: r.trxId,
      status: r.status,
      rejectReason: r.rejectReason,
      createdAt: r.createdAt,
      reviewedAt: r.reviewedAt,
    })),
    total,
    page,
    hasMore: page * pageSize < total,
  };
}

export async function adminApproveTopup(adminId: string, requestId: string, ipAddress?: string) {
  const updated = await prisma.$transaction(async (tx) => {
    const req = await tx.walletTopupRequest.findUnique({ where: { id: requestId } });
    if (!req) throw new AppError(404, "TOPUP_NOT_FOUND", "Top-up request not found");
    if (req.status !== "PENDING") throw new AppError(409, "ALREADY_REVIEWED", "This top-up request was already reviewed");

    const claimed = await tx.walletTopupRequest.updateMany({
      where: { id: requestId, status: "PENDING" },
      data: { status: "APPROVED", reviewedById: adminId, reviewedAt: new Date() },
    });
    if (claimed.count === 0) throw new AppError(409, "ALREADY_REVIEWED", "This top-up request was already reviewed");

    await applyWalletDelta(tx, {
      userId: req.userId,
      type: "TOPUP",
      delta: Number(req.amount),
      note: `${req.method} top-up (${req.trxId})`,
    });

    await recordAudit(tx, {
      adminId,
      action: "WALLET_TOPUP_APPROVED",
      targetType: "wallet_topup_request",
      targetId: req.id,
      targetUserId: req.userId,
      newValue: { amount: Number(req.amount), method: req.method, trxId: req.trxId },
      ipAddress,
    });

    return req;
  });
  return { success: true, id: updated.id };
}

export async function adminRejectTopup(adminId: string, requestId: string, reason: string, ipAddress?: string) {
  await prisma.$transaction(async (tx) => {
    const req = await tx.walletTopupRequest.findUnique({ where: { id: requestId } });
    if (!req) throw new AppError(404, "TOPUP_NOT_FOUND", "Top-up request not found");
    if (req.status !== "PENDING") throw new AppError(409, "ALREADY_REVIEWED", "This top-up request was already reviewed");

    await tx.walletTopupRequest.update({
      where: { id: requestId },
      data: { status: "REJECTED", reviewedById: adminId, reviewedAt: new Date(), rejectReason: reason },
    });

    await recordAudit(tx, {
      adminId,
      action: "WALLET_TOPUP_REJECTED",
      targetType: "wallet_topup_request",
      targetId: req.id,
      targetUserId: req.userId,
      newValue: { reason, trxId: req.trxId },
      ipAddress,
    });
  });
  return { success: true };
}

export async function adminUpdateWalletSettings(adminId: string, input: WalletSettingsValues, ipAddress?: string) {
  const prev = await getWalletSettings();
  const created = await prisma.$transaction(async (tx) => {
    const row = await tx.walletSetting.create({
      data: {
        minBalance: decimal(input.minBalance),
        rideFeePercent: decimal(input.rideFeePercent),
        rideFeeMin: decimal(input.rideFeeMin),
        rideFeeMax: decimal(input.rideFeeMax),
        carpoolLockFee: decimal(input.carpoolLockFee),
        carpoolMonthlyPercent: decimal(input.carpoolMonthlyPercent),
        foodFeePercent: decimal(input.foodFeePercent),
        foodFeeMin: decimal(input.foodFeeMin),
        serviceFeePercent: decimal(input.serviceFeePercent),
        serviceFeeMin: decimal(input.serviceFeeMin),
        serviceFeeMax: decimal(input.serviceFeeMax),
        lateCancelPenalty: decimal(input.lateCancelPenalty),
        lateCancelUserShare: decimal(input.lateCancelUserShare),
        demoEnabled: input.demoEnabled,
        updatedById: adminId,
      },
    });
    await recordAudit(tx, {
      adminId,
      action: "WALLET_SETTINGS_UPDATED",
      targetType: "wallet_setting",
      targetId: row.id,
      oldValue: prev,
      newValue: input,
      ipAddress,
    });
    return row;
  });
  return mapSettings(created);
}

export async function adminAdjustUserWallet(
  adminId: string,
  userId: string,
  amount: number,
  note: string,
  ipAddress?: string,
) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) throw new AppError(404, "USER_NOT_FOUND", "User not found");

  return prisma.$transaction(async (tx) => {
    const result = await applyWalletDelta(tx, {
      userId,
      type: "ADMIN_ADJUST",
      delta: amount,
      note,
    });
    await recordAudit(tx, {
      adminId,
      action: "WALLET_ADMIN_ADJUSTED",
      targetType: "wallet",
      targetUserId: userId,
      newValue: { amount, note, balanceAfter: result.wallet.balance },
      ipAddress,
    });
    return result.wallet;
  });
}

export async function adminCreateSettlement(
  adminId: string,
  input: {
    amount: number;
    method: SettlementMethod;
    destination: string;
    reference?: string;
    note?: string;
  },
  ipAddress?: string,
) {
  const amount = roundTaka(input.amount);
  if (amount <= 0) {
    throw new AppError(400, "INVALID_SETTLEMENT_AMOUNT", "Settlement amount must be greater than ৳0");
  }

  return prisma.$transaction(async (tx) => {
    // Serialize concurrent revenue settlements so available balance cannot be over-withdrawn.
    await tx.$queryRaw`SELECT id FROM platform_revenue_settlements FOR UPDATE`;
    const revenue = await computeRevenueTotals(tx);
    if (amount > revenue.availableToWithdraw) {
      throw new AppError(
        400,
        "EXCEEDS_AVAILABLE_REVENUE",
        `Only ৳${revenue.availableToWithdraw} in earned UniGo revenue is available to withdraw (user wallet balances cannot be withdrawn).`,
      );
    }

    const created = await tx.platformRevenueSettlement.create({
      data: {
        amount: decimal(amount),
        method: input.method,
        destination: input.destination.trim(),
        reference: input.reference?.trim() || null,
        note: input.note?.trim() || null,
        settledById: adminId,
      },
      include: { settledBy: { select: { email: true, profile: { select: { fullName: true } } } } },
    });

    await recordAudit(tx, {
      adminId,
      action: "PLATFORM_REVENUE_SETTLED",
      targetType: "platform_revenue_settlement",
      targetId: created.id,
      newValue: {
        amount,
        method: created.method,
        destination: created.destination,
        reference: created.reference,
        availableAfter: roundTaka(revenue.availableToWithdraw - amount),
      },
      ipAddress,
    });

    return {
      id: created.id,
      amount: Number(created.amount),
      method: created.method,
      destination: created.destination,
      reference: created.reference,
      note: created.note,
      settledByName: created.settledBy.profile?.fullName ?? created.settledBy.email,
      createdAt: created.createdAt,
    };
  });
}
