import { AlertTriangle, CheckCircle2, Minus, Plus, Wallet } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useToast } from "../../components/toast";
import { formErrors } from "../../lib/errors";
import { taka } from "../ride/RideCard";
import { demoAdjustWallet, useWallet, type WalletRole, type WalletSector } from "./wallet-api";
import styles from "./WalletPage.module.css";

const bdt = (amount: number, lang: string) => `৳${taka(amount, lang)}`;

function computeLocalPreview(
  balance: number,
  minRequired: number,
  sector: WalletSector,
  role: WalletRole,
  amount: number,
  deliveryCharge: number,
  monthlyPrice: number,
  settings?: {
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
  },
) {
  const s = settings ?? {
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
  };
  const round = (n: number) => Math.round(n * 100) / 100;
  let giverFee = 0;
  let takerFee = 0;

  if (sector === "RIDE") {
    giverFee = amount > 0 ? Math.min(s.rideFeeMax, Math.max(s.rideFeeMin, round((amount * s.rideFeePercent) / 100))) : s.rideFeeMin;
  } else if (sector === "CARPOOL") {
    takerFee = s.carpoolLockFee;
    giverFee = round(((monthlyPrice || amount) * s.carpoolMonthlyPercent) / 100);
  } else if (sector === "FOOD") {
    giverFee = deliveryCharge > 0 ? Math.max(s.foodFeeMin, round((deliveryCharge * s.foodFeePercent) / 100)) : 0;
  } else if (sector === "SERVICE") {
    giverFee = amount > 0 ? Math.min(s.serviceFeeMax, Math.max(s.serviceFeeMin, round((amount * s.serviceFeePercent) / 100))) : s.serviceFeeMin;
  }

  const yourFee = role === "TAKER" ? takerFee : giverFee;
  return {
    balance,
    minRequired,
    eligible: balance >= minRequired,
    shortfall: Math.max(0, round(minRequired - balance)),
    p2pAmount: round(Math.max(0, sector === "CARPOOL" ? monthlyPrice || amount : amount)),
    yourFee,
    giverFee,
    takerFee,
    projectedBalance: round(balance - yourFee),
    lateCancelPenalty: s.lateCancelPenalty,
  };
}

// Compact wallet balance pill shown in header / navbar.
export function WalletBalancePill() {
  const { i18n } = useTranslation();
  const { wallet } = useWallet();
  if (!wallet) return null;
  const low = !wallet.eligible;
  return (
    <Link to="/wallet" className={`${styles.navPill} ${low ? styles.navPillLow : ""}`} title="UniGo Wallet">
      <Wallet aria-hidden size={14} />
      <span>{bdt(wallet.balance, i18n.language)}</span>
    </Link>
  );
}

// Shown at the top of Ride, Carpool, Food, Service pages (and All Services).
export function WalletGateBanner({ alwaysShow = false }: { alwaysShow?: boolean }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { wallet } = useWallet();
  const [busy, setBusy] = useState(false);

  if (!wallet) return null;
  if (!alwaysShow && wallet.eligible) return null;

  const adjust = async (action: "ADD" | "SUBTRACT") => {
    setBusy(true);
    try {
      await demoAdjustWallet(action);
      toast.show(
        action === "ADD"
          ? t("wallet.demo.added", { amount: bdt(20, i18n.language) })
          : t("wallet.demo.subtracted", { amount: bdt(20, i18n.language) }),
      );
    } catch (failure) {
      toast.show(formErrors(failure, t).form ?? t("errors.generic"), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${styles.banner} ${wallet.eligible ? styles.bannerOk : styles.bannerWarn}`} role="status">
      <div className={styles.bannerText}>
        <strong>
          {wallet.eligible ? (
            <>
              <CheckCircle2 aria-hidden size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
              {t("wallet.banner.readyTitle", { balance: bdt(wallet.balance, i18n.language) })}
            </>
          ) : (
            <>
              <AlertTriangle aria-hidden size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
              {t("wallet.banner.lowTitle", {
                balance: bdt(wallet.balance, i18n.language),
                min: bdt(wallet.minRequired, i18n.language),
              })}
            </>
          )}
        </strong>
        <span>
          {wallet.eligible
            ? t("wallet.banner.readyHint", { min: bdt(wallet.minRequired, i18n.language) })
            : t("wallet.banner.lowHint", {
                shortfall: bdt(wallet.shortfall, i18n.language),
                min: bdt(wallet.minRequired, i18n.language),
              })}
        </span>
      </div>
      <div className={styles.bannerActions}>
        {wallet.demoEnabled && (
          <>
            <button
              type="button"
              className={`${styles.miniBtn} ${styles.miniBtnMinus}`}
              disabled={busy || wallet.balance <= 0}
              onClick={() => void adjust("SUBTRACT")}
            >
              <Minus aria-hidden size={13} /> ৳20
            </button>
            <button
              type="button"
              className={`${styles.miniBtn} ${styles.miniBtnPlus}`}
              disabled={busy}
              onClick={() => void adjust("ADD")}
            >
              <Plus aria-hidden size={13} /> ৳20
            </button>
          </>
        )}
        <Link to="/wallet" className={styles.miniBtn}>
          {wallet.eligible ? t("wallet.open") : t("wallet.rechargeNow")}
        </Link>
      </div>
    </div>
  );
}

// Transparent Wallet & Fee Summary shown before creating, booking, or accepting.
export function WalletActionPreview({
  sector,
  role,
  amount = 0,
  deliveryCharge = 0,
  monthlyPrice = 0,
}: {
  sector: WalletSector;
  role: WalletRole;
  amount?: number;
  deliveryCharge?: number;
  monthlyPrice?: number;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const toast = useToast();
  const { wallet } = useWallet();
  const [busy, setBusy] = useState(false);

  if (!wallet) return null;

  const preview = computeLocalPreview(
    wallet.balance,
    wallet.minRequired,
    sector,
    role,
    amount,
    deliveryCharge,
    monthlyPrice,
    wallet.settings,
  );

  const adjust = async (action: "ADD" | "SUBTRACT") => {
    setBusy(true);
    try {
      await demoAdjustWallet(action);
    } catch (failure) {
      toast.show(formErrors(failure, t).form ?? t("errors.generic"), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.previewBox}>
      <div className={styles.previewHead}>
        <span>
          <Wallet aria-hidden size={15} style={{ verticalAlign: "-2px", marginRight: 6 }} />
          {t("wallet.preview.title")}
        </span>
        <span className={preview.eligible ? styles.txAmountPos : styles.txAmountNeg}>
          {preview.eligible
            ? t("wallet.preview.eligible", { min: bdt(preview.minRequired, lang) })
            : t("wallet.preview.lowShort", { min: bdt(preview.minRequired, lang) })}
        </span>
      </div>

      <div className={styles.previewRow}>
        <span>{t("wallet.preview.currentBalance")}</span>
        <strong>{bdt(preview.balance, lang)}</strong>
      </div>

      <div className={styles.previewRow}>
        <span>{t(`wallet.preview.p2p.${sector}.${role}`)}</span>
        <strong>{bdt(preview.p2pAmount, lang)}</strong>
      </div>

      <div className={styles.previewRow}>
        <span>{t(`wallet.preview.feeLine.${sector}.${role}`)}</span>
        <strong>
          {preview.yourFee > 0
            ? `${bdt(preview.yourFee, lang)} (${t("wallet.preview.fromYourWallet")})`
            : sector === "CARPOOL"
              ? `${bdt(preview.giverFee, lang)} (${t("wallet.preview.fromGiverWallet")})`
              : `${bdt(preview.giverFee, lang)} (${t("wallet.preview.fromGiverWallet")})`}
        </strong>
      </div>

      {preview.yourFee > 0 && (
        <div className={styles.previewRow}>
          <span>{t("wallet.preview.balanceAfter")}</span>
          <strong>{bdt(preview.projectedBalance, lang)}</strong>
        </div>
      )}

      {!preview.eligible && (
        <div className={styles.bannerActions} style={{ marginTop: 4 }}>
          {wallet.demoEnabled && (
            <button
              type="button"
              className={`${styles.miniBtn} ${styles.miniBtnPlus}`}
              disabled={busy}
              onClick={() => void adjust("ADD")}
            >
              <Plus aria-hidden size={13} /> {t("wallet.demo.quickAdd")}
            </button>
          )}
          <Link to="/wallet" className={styles.miniBtn}>
            {t("wallet.rechargeNow")}
          </Link>
        </div>
      )}
    </div>
  );
}
