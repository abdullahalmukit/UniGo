import { Router } from "express";
import { authenticate, authUser } from "../../middleware/authenticate.js";
import { parseInput, validateBody } from "../../middleware/validate.js";
import { demoAdjustWallet, getMyWallet, getWalletActionPreview, submitTopupRequest } from "./wallet.service.js";
import { demoAdjustSchema, previewQuerySchema, topupRequestSchema } from "./wallet.validation.js";

export const walletRouter = Router();
walletRouter.use(authenticate);

walletRouter.get("/", async (req, res) => {
  res.json(await getMyWallet(authUser(req).id));
});

walletRouter.get("/preview", async (req, res) => {
  const query = parseInput(previewQuerySchema, req.query);
  res.json(await getWalletActionPreview(authUser(req).id, query));
});

walletRouter.post("/demo-adjust", validateBody(demoAdjustSchema), async (req, res) => {
  res.json(await demoAdjustWallet(authUser(req).id, req.body.action));
});

walletRouter.post("/topups", validateBody(topupRequestSchema), async (req, res) => {
  res.status(201).json({ topup: await submitTopupRequest(authUser(req).id, req.body) });
});
