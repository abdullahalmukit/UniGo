import { z } from "zod";

export const demoAdjustSchema = z.object({
  action: z.enum(["ADD", "SUBTRACT"]),
});

export const topupRequestSchema = z.object({
  method: z.enum(["BKASH", "NAGAD"]),
  amount: z.coerce.number().min(50, "Minimum top-up is ৳50").max(10000, "Maximum top-up is ৳10,000"),
  senderPhone: z.string().trim().min(6, "Enter sender phone number").max(20),
  trxId: z.string().trim().min(4, "Enter a valid transaction ID").max(64),
});

export const previewQuerySchema = z.object({
  sector: z.enum(["RIDE", "CARPOOL", "FOOD", "SERVICE"]),
  role: z.enum(["TAKER", "GIVER"]).default("TAKER"),
  amount: z.coerce.number().min(0).default(0),
  deliveryCharge: z.coerce.number().min(0).optional(),
  monthlyPrice: z.coerce.number().min(0).optional(),
});

export const adminTopupListQuery = z.object({
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

export const adminRejectTopupSchema = z.object({
  reason: z.string().trim().min(3, "Give a reason").max(300),
});

export const adminUpdateSettingsSchema = z.object({
  minBalance: z.coerce.number().min(0).max(1000),
  rideFeePercent: z.coerce.number().min(0).max(50),
  rideFeeMin: z.coerce.number().min(0).max(200),
  rideFeeMax: z.coerce.number().min(0).max(500),
  carpoolLockFee: z.coerce.number().min(0).max(500),
  carpoolMonthlyPercent: z.coerce.number().min(0).max(50),
  foodFeePercent: z.coerce.number().min(0).max(50),
  foodFeeMin: z.coerce.number().min(0).max(200),
  serviceFeePercent: z.coerce.number().min(0).max(50),
  serviceFeeMin: z.coerce.number().min(0).max(200),
  serviceFeeMax: z.coerce.number().min(0).max(500),
  lateCancelPenalty: z.coerce.number().min(0).max(500),
  lateCancelUserShare: z.coerce.number().min(0).max(500),
  demoEnabled: z.boolean(),
});

export const adminAdjustUserWalletSchema = z.object({
  amount: z.coerce.number().refine((v) => v !== 0 && Math.abs(v) <= 10000, "Amount must be non-zero and within ৳10,000"),
  note: z.string().trim().min(3, "Give a reason").max(255),
});

export const adminCreateSettlementSchema = z.object({
  amount: z.coerce.number().positive("Amount must be greater than ৳0").max(1_000_000, "Amount must be within ৳10,00,000"),
  method: z.enum(["BANK", "BKASH", "NAGAD"]),
  destination: z.string().trim().min(4, "Enter bank account or MFS number").max(120),
  reference: z.string().trim().max(80).optional().or(z.literal("")),
  note: z.string().trim().max(255).optional().or(z.literal("")),
});

export const walletTxQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(5).max(50).default(10),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").optional().or(z.literal("")),
  month: z.string().regex(/^\d{4}-\d{2}$/, "Use YYYY-MM").optional().or(z.literal("")),
  type: z
    .enum(["TOPUP", "DEMO_ADD", "DEMO_SUBTRACT", "PLATFORM_FEE", "PENALTY", "COMPENSATION", "ADMIN_ADJUST"])
    .optional()
    .or(z.literal("")),
  sector: z.enum(["RIDE", "CARPOOL", "FOOD", "SERVICE"]).optional().or(z.literal("")),
});
