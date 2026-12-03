export type WalletSector = "RIDE" | "CARPOOL" | "FOOD" | "SERVICE";
export type WalletRole = "TAKER" | "GIVER";

export type WalletSettingsValues = {
  minBalance: number;
  rideFeePercent: number;
  rideFeeMin: number;
  rideFeeMax: number;
  carpoolLockFee: number;
  carpoolMonthlyPercent: number;
  foodFeePercent: number;
  foodFeeMin: number;
  serviceFeePercent: number;
  serviceFeeMin: number;
  serviceFeeMax: number;
  lateCancelPenalty: number;
  lateCancelUserShare: number;
  demoEnabled: boolean;
};

export const DEFAULT_WALLET_SETTINGS: WalletSettingsValues = {
  minBalance: 50,
  rideFeePercent: 8,
  rideFeeMin: 5,
  rideFeeMax: 15,
  carpoolLockFee: 30,
  carpoolMonthlyPercent: 5,
  foodFeePercent: 10,
  foodFeeMin: 5,
  serviceFeePercent: 10,
  serviceFeeMin: 5,
  serviceFeeMax: 20,
  lateCancelPenalty: 20,
  lateCancelUserShare: 10,
  demoEnabled: true,
};

export const DEMO_WALLET_STEP = 20;

export function roundTaka(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeRevenueSummary(input: {
  feeRevenue: number;
  penaltyGross: number;
  compensationPaid: number;
  withdrawnTotal: number;
}) {
  const totalFeeRevenue = roundTaka(Math.max(0, input.feeRevenue));
  const netPenaltyRevenue = Math.max(0, roundTaka(input.penaltyGross - input.compensationPaid));
  const totalUniGoIncome = roundTaka(totalFeeRevenue + netPenaltyRevenue);
  const totalWithdrawn = roundTaka(Math.max(0, input.withdrawnTotal));
  const availableToWithdraw = Math.max(0, roundTaka(totalUniGoIncome - totalWithdrawn));
  return {
    totalFeeRevenue,
    netPenaltyRevenue,
    totalUniGoIncome,
    totalWithdrawn,
    availableToWithdraw,
  };
}

export function getDhakaMonthBounds(month: string): { start: Date; end: Date } {
  const [yearStr, monthStr] = month.split("-");
  const year = Number(yearStr);
  const mon = Number(monthStr);
  const nextYear = mon === 12 ? year + 1 : year;
  const nextMon = mon === 12 ? 1 : mon + 1;
  const startIso = `${yearStr}-${monthStr}-01T00:00:00.000+06:00`;
  const endIso = `${nextYear}-${String(nextMon).padStart(2, "0")}-01T00:00:00.000+06:00`;
  return { start: new Date(startIso), end: new Date(endIso) };
}

export function getDhakaDayBounds(date: string): { start: Date; end: Date } {
  const start = new Date(`${date}T00:00:00.000+06:00`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function computeSectorFee(
  sector: WalletSector,
  amounts: { baseAmount?: number; deliveryCharge?: number; monthlyPrice?: number; isCarpoolLock?: boolean },
  settings: WalletSettingsValues,
): number {
  switch (sector) {
    case "RIDE": {
      const fare = Math.max(0, amounts.baseAmount ?? 0);
      if (fare <= 0) return settings.rideFeeMin;
      return clamp(roundTaka((fare * settings.rideFeePercent) / 100), settings.rideFeeMin, settings.rideFeeMax);
    }
    case "CARPOOL": {
      if (amounts.isCarpoolLock) return roundTaka(settings.carpoolLockFee);
      const monthly = Math.max(0, amounts.monthlyPrice ?? amounts.baseAmount ?? 0);
      return roundTaka((monthly * settings.carpoolMonthlyPercent) / 100);
    }
    case "FOOD": {
      const delivery = Math.max(0, amounts.deliveryCharge ?? 0);
      if (delivery <= 0) return 0;
      return Math.max(settings.foodFeeMin, roundTaka((delivery * settings.foodFeePercent) / 100));
    }
    case "SERVICE": {
      const offered = Math.max(0, amounts.baseAmount ?? 0);
      if (offered <= 0) return settings.serviceFeeMin;
      return clamp(roundTaka((offered * settings.serviceFeePercent) / 100), settings.serviceFeeMin, settings.serviceFeeMax);
    }
  }
}

export function buildWalletPreview(input: {
  balance: number;
  settings: WalletSettingsValues;
  sector: WalletSector;
  role: WalletRole;
  amount?: number;
  deliveryCharge?: number;
  monthlyPrice?: number;
}) {
  const balance = roundTaka(input.balance);
  const minRequired = roundTaka(input.settings.minBalance);
  const eligible = balance >= minRequired;
  const shortfall = Math.max(0, roundTaka(minRequired - balance));
  const p2pAmount = roundTaka(Math.max(0, input.amount ?? input.monthlyPrice ?? 0));

  let giverFee = 0;
  let takerFee = 0;

  if (input.sector === "CARPOOL") {
    takerFee = roundTaka(input.settings.carpoolLockFee);
    giverFee = computeSectorFee("CARPOOL", { monthlyPrice: input.monthlyPrice ?? p2pAmount }, input.settings);
  } else if (input.sector === "FOOD") {
    giverFee = computeSectorFee("FOOD", { deliveryCharge: input.deliveryCharge ?? 0 }, input.settings);
  } else {
    giverFee = computeSectorFee(input.sector, { baseAmount: p2pAmount }, input.settings);
  }

  const yourFee = input.role === "TAKER" ? takerFee : giverFee;
  const giverNet = roundTaka(Math.max(0, p2pAmount - giverFee));
  const projectedBalance = roundTaka(balance - yourFee);

  return {
    balance,
    minRequired,
    eligible,
    shortfall,
    sector: input.sector,
    role: input.role,
    p2pAmount,
    takerPaysP2p: p2pAmount,
    giverReceivesP2p: p2pAmount,
    giverFee,
    takerFee,
    yourFee,
    giverNetAfterFee: giverNet,
    projectedBalance,
    lateCancelPenalty: roundTaka(input.settings.lateCancelPenalty),
  };
}
