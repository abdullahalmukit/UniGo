import { Router } from "express";
import { authenticate, authUser } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/authorize.js";
import { parseInput, validateBody } from "../../middleware/validate.js";
import {
  adminAdjustUserWallet,
  adminApproveTopup,
  adminCreateSettlement,
  adminListTopups,
  adminListWalletTransactions,
  adminRejectTopup,
  adminUpdateWalletSettings,
  adminWalletOverview,
  getWalletSettings,
} from "./wallet.service.js";
import {
  adminAdjustUserWalletSchema,
  adminCreateSettlementSchema,
  adminRejectTopupSchema,
  adminTopupListQuery,
  adminUpdateSettingsSchema,
  walletTxQuerySchema,
} from "./wallet.validation.js";

export const adminWalletRouter = Router();
adminWalletRouter.use(authenticate, requireRole("MODERATOR", "SUPER_ADMIN"));
const superAdminOnly = requireRole("SUPER_ADMIN");

adminWalletRouter.get("/overview", async (_req, res) => {
  res.json(await adminWalletOverview());
});

adminWalletRouter.get("/transactions", async (req, res) => {
  const query = parseInput(walletTxQuerySchema, req.query);
  res.json(await adminListWalletTransactions(query));
});

adminWalletRouter.get("/topups", async (req, res) => {
  const query = parseInput(adminTopupListQuery, req.query);
  res.json(await adminListTopups(query.status, query.page));
});

adminWalletRouter.post("/topups/:id/approve", async (req, res) => {
  res.json(await adminApproveTopup(authUser(req).id, String(req.params.id), req.ip));
});

adminWalletRouter.post("/topups/:id/reject", validateBody(adminRejectTopupSchema), async (req, res) => {
  res.json(await adminRejectTopup(authUser(req).id, String(req.params.id), req.body.reason, req.ip));
});

adminWalletRouter.get("/settings", async (_req, res) => {
  res.json({ settings: await getWalletSettings() });
});

adminWalletRouter.put("/settings", superAdminOnly, validateBody(adminUpdateSettingsSchema), async (req, res) => {
  const settings = await adminUpdateWalletSettings(authUser(req).id, req.body, req.ip);
  res.json({ settings });
});

adminWalletRouter.post("/users/:userId/adjust", superAdminOnly, validateBody(adminAdjustUserWalletSchema), async (req, res) => {
  const wallet = await adminAdjustUserWallet(
    authUser(req).id,
    String(req.params.userId),
    req.body.amount,
    req.body.note,
    req.ip,
  );
  res.json({ wallet });
});

adminWalletRouter.post("/settlements", superAdminOnly, validateBody(adminCreateSettlementSchema), async (req, res) => {
  const settlement = await adminCreateSettlement(authUser(req).id, req.body, req.ip);
  res.status(201).json({ settlement });
});
