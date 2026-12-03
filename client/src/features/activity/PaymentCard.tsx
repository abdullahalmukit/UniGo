import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ConfirmSheet } from "../../components/ConfirmSheet";
import { ToneChip } from "../../components/StatusChip";
import { useToast } from "../../components/toast";
import { buttonStyles } from "../../components/ui";
import { formErrors } from "../../lib/errors";
import { taka } from "../ride/RideCard";
import { getPayment, markPaid, PAYMENT_METHODS, setPaymentMethod, type Payment } from "./extras-api";
import styles from "./extras.module.css";

// The payment record of an accepted activity (proposal 16, B3b-2). UniGo
// never takes a payment: either person picks how it is paid, and only the
// person who receives the money marks it paid (final).
export function PaymentCard({ activityId, onChanged }: { activityId: string; onChanged?: (payment: Payment) => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [payment, setPayment] = useState<Payment | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  // Local flag: Taker clicked "I've paid" — shows waiting hint until Giver marks received
  const [payerNotified, setPayerNotified] = useState(false);

  const load = useCallback(() => {
    getPayment(activityId)
      .then(setPayment)
      .catch(() => setPayment(null));
  }, [activityId]);
  useEffect(load, [load]);

  if (!payment || payment.available === false) return null;

  const isPayer = payment.payee === "OTHER";
  const isPayee = payment.payee === "ME";

  const choose = async (method: (typeof PAYMENT_METHODS)[number]) => {
    setBusy(true);
    try {
      const updated = await setPaymentMethod(activityId, method);
      setPayment(updated);
      onChanged?.(updated);
      setPayerNotified(false); // reset if they change method
    } catch (failure) {
      toast.show(formErrors(failure, t).form ?? t("errors.generic"), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.card} aria-labelledby={`pay-${activityId}`}>
      <div className={styles.row}>
        <h2 id={`pay-${activityId}`} className={styles.title}>
          {t("payment.title")}
        </h2>
        <ToneChip tone={payment.status === "PAID" ? "green" : "amber"} label={t(`payment.status.${payment.status}`)} />
      </div>
      <p className={styles.amount}>
        ৳{taka(payment.amount, i18n.language)} · {isPayee ? t("payment.youReceive") : t("payment.youPay")}
      </p>
      {payment.foodCost !== undefined && payment.foodCost !== null && (
        <p className={styles.note}>
          {t("payment.foodSplit", { food: taka(payment.foodCost, i18n.language), charge: taka(payment.deliveryCharge ?? 0, i18n.language) })}
        </p>
      )}

      {/* Method selector — both can choose while UNPAID */}
      <div className={styles.methods} role="group" aria-label={t("payment.method")}>
        {PAYMENT_METHODS.map((method) => (
          <button
            key={method}
            type="button"
            className={styles.method}
            aria-pressed={payment.method === method}
            disabled={busy || !payment.canChooseMethod}
            onClick={() => void choose(method)}
          >
            {t(`payment.methods.${method}`)}
          </button>
        ))}
      </div>

      {/* ── PAYER (Requester / Taker) side ── */}
      {isPayer && payment.status === "UNPAID" && (
        <>
          {!payment.method && (
            <p className={styles.note}>{t("payment.chooseFirst")}</p>
          )}
          {payment.method && !payerNotified && (
            /* Method chosen → show "I've paid" button */
            <button
              type="button"
              className={buttonStyles.primary}
              disabled={busy}
              onClick={() => {
                setPayerNotified(true);
                toast.show(t("payment.payerNotifiedToast"));
              }}
            >
              {t("payment.markPaidPayer")}
            </button>
          )}
          {payment.method && payerNotified && (
            /* After clicking "I've paid" → waiting hint */
            <p className={styles.note}>
              {t("payment.payerSentHint", { method: t(`payment.methods.${payment.method}`) })}
            </p>
          )}
        </>
      )}

      {/* ── PAYEE (Giver / Accepter) side — shows what method + confirm ── */}
      {isPayee && payment.status === "UNPAID" && (
        <>
          {payment.method ? (
            <>
              <p className={styles.note}>
                {t("payment.payeeSentInfo", { amount: taka(payment.amount, i18n.language), method: t(`payment.methods.${payment.method}`) })}
              </p>
              <button
                type="button"
                className={buttonStyles.secondary}
                disabled={!payment.canMarkPaid || busy}
                onClick={() => setConfirm(true)}
              >
                {t("payment.markPaid")}
              </button>
            </>
          ) : (
            <p className={styles.note}>{t("payment.payeeWaitingMethod")}</p>
          )}
        </>
      )}

      {payment.foodCost !== undefined && payment.foodCost !== null && payment.status === "UNPAID" && (
        <p className={styles.note}>{t("payment.foodMethodInOrder")}</p>
      )}
      <p className={styles.note}>{t("payment.noGateway")}</p>

      <ConfirmSheet
        title={t("payment.confirmTitle")}
        open={confirm}
        onClose={() => setConfirm(false)}
        confirmLabel={t("payment.markPaid")}
        onConfirm={async () => {
          const updated = await markPaid(activityId);
          setPayment(updated);
          setConfirm(false);
          onChanged?.(updated);
          toast.show(t("payment.marked"));
        }}
      >
        <p className={styles.note}>{t("payment.confirmText", { amount: taka(payment.amount, i18n.language) })}</p>
      </ConfirmSheet>
    </section>
  );
}
