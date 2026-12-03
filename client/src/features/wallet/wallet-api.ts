import { useEffect, useState } from "react";
import { useSession } from "../../app/use-session";
import { api } from "../../lib/api";

export type WalletSector = "RIDE" | "CARPOOL" | "FOOD" | "SERVICE";
export type WalletRole = "TAKER" | "GIVER";

export type WalletSettings = {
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

export type WalletTxType =
  | "TOPUP"
  | "DEMO_ADD"
  | "DEMO_SUBTRACT"
  | "PLATFORM_FEE"
  | "PENALTY"
  | "COMPENSATION"
  | "ADMIN_ADJUST";

export type WalletTransaction = {
  id: string;
  userId?: string;
  userName?: string;
  type: WalletTxType;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  activityId: string | null;
  sector: WalletSector | null;
  note: string | null;
  createdAt: string;
};

export type WalletTxFilterParams = {
  page?: number;
  pageSize?: number;
  date?: string;
  month?: string;
  type?: WalletTxType | "";
  sector?: WalletSector | "";
};

export type WalletTransactionsPage = {
  items: WalletTransaction[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasMore: boolean;
  summary: {
    totalCredits: number;
    totalDebits: number;
  };
};

export type WalletTopupItem = {
  id: string;
  method: "BKASH" | "NAGAD" | "CASH";
  amount: number;
  senderPhone: string;
  trxId: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  rejectReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
};

export type WalletSummary = {
  balance: number;
  minRequired: number;
  eligible: boolean;
  shortfall: number;
  totalRecharged: number;
  totalFeesPaid: number;
  demoEnabled: boolean;
  settings: WalletSettings;
  transactions: WalletTransaction[];
  topupRequests: WalletTopupItem[];
};

export type WalletPreview = {
  balance: number;
  minRequired: number;
  eligible: boolean;
  shortfall: number;
  sector: WalletSector;
  role: WalletRole;
  p2pAmount: number;
  takerPaysP2p: number;
  giverReceivesP2p: number;
  giverFee: number;
  takerFee: number;
  yourFee: number;
  giverNetAfterFee: number;
  projectedBalance: number;
  lateCancelPenalty: number;
};

type Listener = (wallet: WalletSummary | null) => void;
let cachedWallet: WalletSummary | null = null;
const listeners = new Set<Listener>();

function publishWallet(next: WalletSummary | null) {
  cachedWallet = next;
  for (const listener of listeners) listener(next);
}

export async function refreshWallet(): Promise<WalletSummary | null> {
  try {
    const data = await api<WalletSummary>("/wallet");
    publishWallet(data);
    return data;
  } catch {
    return null;
  }
}

export function clearWalletCache() {
  publishWallet(null);
}

export function useWallet() {
  const session = useSession();
  const [wallet, setWallet] = useState<WalletSummary | null>(cachedWallet);

  useEffect(() => {
    listeners.add(setWallet);
    if (session.status === "authenticated") {
      void refreshWallet();
    } else if (session.status === "guest") {
      publishWallet(null);
    }
    return () => {
      listeners.delete(setWallet);
    };
  }, [session.status]);

  return { wallet, reload: refreshWallet };
}

export async function demoAdjustWallet(action: "ADD" | "SUBTRACT"): Promise<WalletSummary> {
  const data = await api<WalletSummary>("/wallet/demo-adjust", {
    method: "POST",
    body: { action },
  });
  publishWallet(data);
  return data;
}

export async function submitTopupRequest(body: {
  method: "BKASH" | "NAGAD";
  amount: number;
  senderPhone: string;
  trxId: string;
}) {
  const res = await api<{ topup: WalletTopupItem }>("/wallet/topups", {
    method: "POST",
    body,
  });
  await refreshWallet();
  return res.topup;
}

export async function getWalletPreview(params: {
  sector: WalletSector;
  role: WalletRole;
  amount?: number;
  deliveryCharge?: number;
  monthlyPrice?: number;
}) {
  const q = new URLSearchParams({
    sector: params.sector,
    role: params.role,
    amount: String(Math.max(0, params.amount ?? 0)),
  });
  if (params.deliveryCharge !== undefined) q.set("deliveryCharge", String(Math.max(0, params.deliveryCharge)));
  if (params.monthlyPrice !== undefined) q.set("monthlyPrice", String(Math.max(0, params.monthlyPrice)));
  return api<WalletPreview>(`/wallet/preview?${q.toString()}`);
}

function buildTxQuery(params: WalletTxFilterParams) {
  const q = new URLSearchParams();
  if (params.page) q.set("page", String(params.page));
  if (params.pageSize) q.set("pageSize", String(params.pageSize));
  if (params.date) q.set("date", params.date);
  if (params.month) q.set("month", params.month);
  if (params.type) q.set("type", params.type);
  if (params.sector) q.set("sector", params.sector);
  return q.toString();
}

export const listMyWalletTransactions = (params: WalletTxFilterParams = {}) =>
  api<WalletTransactionsPage>(`/wallet/transactions?${buildTxQuery(params)}`);

// ---- Admin Wallet API -------------------------------------------------------

export type SettlementMethod = "BANK" | "BKASH" | "NAGAD";

export type AdminSettlementRow = {
  id: string;
  amount: number;
  method: SettlementMethod;
  destination: string;
  reference: string | null;
  note: string | null;
  settledByName: string;
  createdAt: string;
};

export type AdminWalletOverview = {
  settings: WalletSettings;
  stats: {
    walletsCount: number;
    totalUserBalances: number;
    totalRecharged: number;
    realTopupsTotal: number;
    demoCreditsNet: number;
    pendingTopups: number;
    totalFeeRevenue: number;
    netPenaltyRevenue: number;
    totalUniGoIncome: number;
    todayIncome: number;
    monthIncome: number;
    totalWithdrawn: number;
    availableToWithdraw: number;
  };
  sectorTotals: Record<WalletSector, { revenue: number; count: number }>;
  recentSettlements: AdminSettlementRow[];
  recentTransactions: {
    id: string;
    userId: string;
    userName: string;
    type: string;
    amount: number;
    sector: WalletSector | null;
    note: string | null;
    createdAt: string;
  }[];
};

export type AdminTopupRow = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  userPhone: string;
  method: "BKASH" | "NAGAD" | "CASH";
  amount: number;
  senderPhone: string;
  trxId: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  rejectReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
};

export const adminGetWalletOverview = () => api<AdminWalletOverview>("/admin/wallet/overview");

export const adminListWalletTopups = (status?: "PENDING" | "APPROVED" | "REJECTED", page = 1) => {
  const q = new URLSearchParams({ page: String(page) });
  if (status) q.set("status", status);
  return api<{ items: AdminTopupRow[]; total: number; page: number; hasMore: boolean }>(`/admin/wallet/topups?${q.toString()}`);
};

export const adminApproveWalletTopup = (id: string) =>
  api<{ success: boolean }>(`/admin/wallet/topups/${id}/approve`, { method: "POST" });

export const adminRejectWalletTopup = (id: string, reason: string) =>
  api<{ success: boolean }>(`/admin/wallet/topups/${id}/reject`, { method: "POST", body: { reason } });

export const adminUpdateWalletSettings = (body: WalletSettings) =>
  api<{ settings: WalletSettings }>("/admin/wallet/settings", { method: "PUT", body });

export const adminCreateWalletSettlement = (body: {
  amount: number;
  method: SettlementMethod;
  destination: string;
  reference?: string;
  note?: string;
}) => api<{ settlement: AdminSettlementRow }>("/admin/wallet/settlements", { method: "POST", body });

export const adminAdjustUserWallet = (userId: string, body: { amount: number; note: string }) =>
  api<{ wallet: { balance: number } }>(`/admin/wallet/users/${userId}/adjust`, { method: "POST", body });

export const adminListWalletTransactions = (params: WalletTxFilterParams = {}) =>
  api<WalletTransactionsPage>(`/admin/wallet/transactions?${buildTxQuery(params)}`);
