import { AlertTriangle, CheckCircle2, Minus, Plus, Wallet } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { FormAlert, SubmitButton } from "../../components/form";
import { useToast } from "../../components/toast";
import { formatRideTime } from "../../lib/dates";
import { formErrors } from "../../lib/errors";
import { SkeletonList, SubPageHeader } from "../account/SubPage";
import { taka } from "../ride/RideCard";
import { demoAdjustWallet, submitTopupRequest, useWallet } from "./wallet-api";
import styles from "./WalletPage.module.css";

const bdt = (amount: number, lang: string) => `৳${taka(amount, lang)}`;

export function WalletPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const toast = useToast();
  const { wallet } = useWallet();

  const [demoBusy, setDemoBusy] = useState(false);
  const [method, setMethod] = useState<"BKASH" | "NAGAD">("BKASH");
  const [amount, setAmount] = useState("100");
  const [senderPhone, setSenderPhone] = useState("");
  const [trxId, setTrxId] = useState("");
  const [topupBusy, setTopupBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (!wallet) {
    return (
      <div className={styles.page}>
        <SubPageHeader title={t("wallet.title")} back="/account" />
        <SkeletonList rows={4} />
      </div>
    );
  }

  const handleDemo = async (action: "ADD" | "SUBTRACT") => {
    setDemoBusy(true);
    try {
      await demoAdjustWallet(action);
      toast.show(
        action === "ADD"
          ? t("wallet.demo.added", { amount: bdt(20, lang) })
          : t("wallet.demo.subtracted", { amount: bdt(20, lang) }),
      );
    } catch (failure) {
      toast.show(formErrors(failure, t).form ?? t("errors.generic"), "error");
    } finally {
      setDemoBusy(false);
    }
  };

  const handleTopup = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount < wallet.minRequired) {
      setFormError(t("wallet.topup.minError", { min: bdt(wallet.minRequired, lang) }));
      return;
    }
    if (!senderPhone.trim() || !trxId.trim()) {
      setFormError(t("errors.required"));
      return;
    }

    setTopupBusy(true);
    try {
      await submitTopupRequest({
        method,
        amount: numAmount,
        senderPhone: senderPhone.trim(),
        trxId: trxId.trim(),
      });
      toast.show(t("wallet.topup.submitted"));
      setSenderPhone("");
      setTrxId("");
    } catch (failure) {
      const parsed = formErrors(failure, t);
      setFormError(parsed.form ?? Object.values(parsed.fields)[0] ?? t("errors.generic"));
    } finally {
      setTopupBusy(false);
    }
  };

  return (
    <div className={styles.page}>
      <SubPageHeader title={t("wallet.title")} back="/account" />

      {/* Hero Balance Card */}
      <section className={styles.heroCard}>
        <div className={styles.heroTop}>
          <div>
            <div className={styles.balanceLabel}>{t("wallet.availableBalance")}</div>
            <div className={styles.balanceValue}>{bdt(wallet.balance, lang)}</div>
          </div>
          <span className={`${styles.statusPill} ${wallet.eligible ? styles.statusOk : styles.statusLow}`}>
            {wallet.eligible ? <CheckCircle2 aria-hidden size={14} /> : <AlertTriangle aria-hidden size={14} />}
            {wallet.eligible
              ? t("wallet.statusReady", { min: bdt(wallet.minRequired, lang) })
              : t("wallet.statusLow", { min: bdt(wallet.minRequired, lang) })}
          </span>
        </div>

        <div className={styles.heroStats}>
          <span>
            {t("wallet.totalRecharged")}: <strong>{bdt(wallet.totalRecharged, lang)}</strong>
          </span>
          <span>
            {t("wallet.totalFeesPaid")}: <strong>{bdt(wallet.totalFeesPaid, lang)}</strong>
          </span>
          <span>
            {t("wallet.minRequiredLabel")}: <strong>{bdt(wallet.minRequired, lang)}</strong>
          </span>
        </div>
      </section>

      {!wallet.eligible && (
        <FormAlert tone="error">
          {t("wallet.banner.lowHint", {
            shortfall: bdt(wallet.shortfall, lang),
            min: bdt(wallet.minRequired, lang),
          })}
        </FormAlert>
      )}

      {/* Demo +20 / -20 Controls */}
      {wallet.demoEnabled && (
        <section className={styles.demoCard}>
          <div className={styles.demoInfo}>
            <span className={styles.demoTitle}>
              <Wallet aria-hidden size={15} style={{ verticalAlign: "-2px", marginRight: 6 }} />
              {t("wallet.demo.title")}
            </span>
            <span className={styles.demoSub}>{t("wallet.demo.subtitle")}</span>
          </div>
          <div className={styles.demoControls}>
            <button
              type="button"
              className={`${styles.demoBtn} ${styles.demoMinus}`}
              disabled={demoBusy || wallet.balance <= 0}
              onClick={() => void handleDemo("SUBTRACT")}
            >
              <Minus aria-hidden size={16} /> ৳20
            </button>
            <span className={styles.demoBalanceMid}>{bdt(wallet.balance, lang)}</span>
            <button
              type="button"
              className={`${styles.demoBtn} ${styles.demoPlus}`}
              disabled={demoBusy}
              onClick={() => void handleDemo("ADD")}
            >
              <Plus aria-hidden size={16} /> ৳20
            </button>
          </div>
        </section>
      )}

      {/* Transparent Fee Rules across 4 Sectors */}
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("wallet.rules.title")}</h2>
        <div className={styles.rulesGrid}>
          <div className={styles.ruleBox}>
            <span className={styles.ruleSector}>{t("features.ride.name")}</span>
            <span className={styles.ruleMain}>
              {wallet.settings.rideFeePercent}% (৳{wallet.settings.rideFeeMin}–৳{wallet.settings.rideFeeMax})
            </span>
            <span className={styles.ruleNote}>{t("wallet.rules.rideNote")}</span>
          </div>
          <div className={styles.ruleBox}>
            <span className={styles.ruleSector}>{t("features.carpool.name")}</span>
            <span className={styles.ruleMain}>
              ৳{wallet.settings.carpoolLockFee} + {wallet.settings.carpoolMonthlyPercent}%
            </span>
            <span className={styles.ruleNote}>{t("wallet.rules.carpoolNote")}</span>
          </div>
          <div className={styles.ruleBox}>
            <span className={styles.ruleSector}>{t("features.food.name")}</span>
            <span className={styles.ruleMain}>
              {wallet.settings.foodFeePercent}% (min ৳{wallet.settings.foodFeeMin})
            </span>
            <span className={styles.ruleNote}>{t("wallet.rules.foodNote")}</span>
          </div>
          <div className={styles.ruleBox}>
            <span className={styles.ruleSector}>{t("features.service.name")}</span>
            <span className={styles.ruleMain}>
              {wallet.settings.serviceFeePercent}% (৳{wallet.settings.serviceFeeMin}–৳{wallet.settings.serviceFeeMax})
            </span>
            <span className={styles.ruleNote}>{t("wallet.rules.serviceNote")}</span>
          </div>
        </div>
        <p className={styles.demoSub}>
          {t("wallet.rules.penaltyNote", {
            penalty: bdt(wallet.settings.lateCancelPenalty, lang),
            share: bdt(wallet.settings.lateCancelUserShare, lang),
          })}
        </p>
      </section>

      {/* Manual bKash / Nagad Top-Up Request */}
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("wallet.topup.title")}</h2>
        <p className={styles.demoSub}>{t("wallet.topup.hint")}</p>
        {formError && <FormAlert>{formError}</FormAlert>}
        <form onSubmit={handleTopup} className={styles.txList}>
          <div className={styles.formGrid}>
            <label className={styles.field}>
              {t("wallet.topup.method")}
              <select
                className={styles.select}
                value={method}
                onChange={(e) => setMethod(e.target.value as "BKASH" | "NAGAD")}
              >
                <option value="BKASH">bKash</option>
                <option value="NAGAD">Nagad</option>
              </select>
            </label>
            <label className={styles.field}>
              {t("wallet.topup.amount")}
              <input
                type="number"
                min={wallet.minRequired}
                max={10000}
                className={styles.input}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              {t("wallet.topup.senderPhone")}
              <input
                type="text"
                className={styles.input}
                placeholder="017XXXXXXXX"
                value={senderPhone}
                onChange={(e) => setSenderPhone(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              {t("wallet.topup.trxId")}
              <input
                type="text"
                className={styles.input}
                placeholder="TXN1234567"
                value={trxId}
                onChange={(e) => setTrxId(e.target.value)}
              />
            </label>
          </div>
          <div>
            <SubmitButton busy={topupBusy}>{t("wallet.topup.submit")}</SubmitButton>
          </div>
        </form>

        {wallet.topupRequests.length > 0 && (
          <div className={styles.txList}>
            {wallet.topupRequests.map((req) => (
              <div key={req.id} className={styles.txRow}>
                <div className={styles.txLeft}>
                  <span className={styles.txNote}>
                    {req.method} • {bdt(req.amount, lang)} ({req.trxId})
                  </span>
                  <span className={styles.txMeta}>
                    {formatRideTime(req.createdAt, lang)}
                    {req.rejectReason ? ` — ${req.rejectReason}` : ""}
                  </span>
                </div>
                <span className={req.status === "APPROVED" ? styles.txAmountPos : req.status === "REJECTED" ? styles.txAmountNeg : styles.txMeta}>
                  {req.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Transaction History */}
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("wallet.history.title")}</h2>
        {wallet.transactions.length === 0 ? (
          <p className={styles.demoSub}>{t("wallet.history.empty")}</p>
        ) : (
          <div className={styles.txList}>
            {wallet.transactions.map((tx) => (
              <div key={tx.id} className={styles.txRow}>
                <div className={styles.txLeft}>
                  <span className={styles.txNote}>
                    {tx.note ?? t(`wallet.txType.${tx.type}`)}
                    {tx.sector ? ` • ${tx.sector}` : ""}
                  </span>
                  <span className={styles.txMeta}>
                    {formatRideTime(tx.createdAt, lang)} • {t("wallet.history.after", { balance: bdt(tx.balanceAfter, lang) })}
                  </span>
                </div>
                <span className={tx.amount >= 0 ? styles.txAmountPos : styles.txAmountNeg}>
                  {tx.amount >= 0 ? `+${bdt(tx.amount, lang)}` : `-${bdt(Math.abs(tx.amount), lang)}`}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
