import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { FormAlert, TextField } from "../../components/form";
import { buttonStyles, PageHeader, Section } from "../../components/ui";
import { taka } from "../ride/RideCard";
import {
  adminApproveWalletTopup,
  adminGetWalletOverview,
  adminListWalletTopups,
  adminRejectWalletTopup,
  adminUpdateWalletSettings,
  type AdminTopupRow,
  type AdminWalletOverview,
  type WalletSettings,
} from "../wallet/wallet-api";
import { adminError, formatDateTime, Loaded, useAdminRole, useLoad } from "./admin-ui";
import styles from "./admin.module.css";

const bdt = (amount: number, lang: string) => `৳${taka(amount, lang)}`;

export function AdminWalletPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const role = useAdminRole();
  const { state, reload } = useLoad(adminGetWalletOverview, []);
  const [topups, setTopups] = useState<AdminTopupRow[]>([]);
  const [topupFilter, setTopupFilter] = useState<"PENDING" | "APPROVED" | "REJECTED" | "">("PENDING");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadTopups = async (status: "PENDING" | "APPROVED" | "REJECTED" | "") => {
    try {
      const res = await adminListWalletTopups(status || undefined, 1);
      setTopups(res.items);
    } catch {
      setTopups([]);
    }
  };

  useEffect(() => {
    void loadTopups(topupFilter);
  }, [topupFilter]);

  const approve = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      await adminApproveWalletTopup(id);
      setNotice(t("admin.wallet.approved"));
      await Promise.all([reload(), loadTopups(topupFilter)]);
    } catch (failure) {
      setError(adminError(failure, t));
    } finally {
      setBusyId(null);
    }
  };

  const reject = async (id: string) => {
    const reason = window.prompt(t("admin.wallet.rejectPrompt"), "Invalid or unmatched TrxID");
    if (!reason || reason.trim().length < 3) return;
    setBusyId(id);
    setError(null);
    try {
      await adminRejectWalletTopup(id, reason.trim());
      setNotice(t("admin.wallet.rejected"));
      await Promise.all([reload(), loadTopups(topupFilter)]);
    } catch (failure) {
      setError(adminError(failure, t));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <PageHeader title={t("admin.nav.wallet")} />
      <div className={styles.stack}>
        {error && <FormAlert>{error}</FormAlert>}
        {notice && <FormAlert tone="success">{notice}</FormAlert>}

        <Loaded state={state} reload={reload}>
          {(data) => (
            <>
              <OverviewSection data={data} lang={lang} />

              <Section title={t("admin.wallet.topupsTitle")}>
                <div className={styles.row} style={{ gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                  {(["PENDING", "APPROVED", "REJECTED", ""] as const).map((status) => (
                    <button
                      key={status || "ALL"}
                      type="button"
                      className={topupFilter === status ? buttonStyles.primary : buttonStyles.secondary}
                      onClick={() => setTopupFilter(status)}
                    >
                      {status || t("activity.filters.all")}
                    </button>
                  ))}
                </div>

                {topups.length === 0 ? (
                  <p className={styles.muted}>{t("admin.wallet.noTopups")}</p>
                ) : (
                  <ul className={styles.list}>
                    {topups.map((item) => (
                      <li key={item.id} className={styles.row} style={{ flexWrap: "wrap", gap: 10 }}>
                        <div>
                          <strong>
                            {item.userName} ({item.method} {bdt(item.amount, lang)})
                          </strong>
                          <div className={styles.muted}>
                            TrxID: <code>{item.trxId}</code> • {item.senderPhone} • {formatDateTime(item.createdAt, lang)}
                          </div>
                        </div>
                        {item.status === "PENDING" ? (
                          <div style={{ display: "flex", gap: 8 }}>
                            <button
                              type="button"
                              className={buttonStyles.primary}
                              disabled={busyId === item.id}
                              onClick={() => void approve(item.id)}
                            >
                              {t("admin.wallet.approve")}
                            </button>
                            <button
                              type="button"
                              className={buttonStyles.secondary}
                              disabled={busyId === item.id}
                              onClick={() => void reject(item.id)}
                            >
                              {t("admin.wallet.reject")}
                            </button>
                          </div>
                        ) : (
                          <span className={styles.muted}>{item.status}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Section>

              {role === "SUPER_ADMIN" && <WalletSettingsForm initial={data.settings} onSaved={reload} />}

              <Section title={t("admin.wallet.recentTitle")}>
                {data.recentTransactions.length === 0 ? (
                  <p className={styles.muted}>{t("wallet.history.empty")}</p>
                ) : (
                  <ul className={styles.list}>
                    {data.recentTransactions.map((tx) => (
                      <li key={tx.id} className={styles.row}>
                        <span>
                          <strong>{tx.userName}</strong> — {tx.note ?? tx.type}
                          {tx.sector ? ` (${tx.sector})` : ""}
                        </span>
                        <span>
                          {tx.amount >= 0 ? `+${bdt(tx.amount, lang)}` : `-${bdt(Math.abs(tx.amount), lang)}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            </>
          )}
        </Loaded>
      </div>
    </>
  );
}

function OverviewSection({ data, lang }: { data: AdminWalletOverview; lang: string }) {
  const { t } = useTranslation();
  return (
    <Section title={t("admin.wallet.revenueTitle")}>
      <div className={styles.list}>
        <div className={styles.row}>
          <span>{t("admin.wallet.totalUniGoIncome")}</span>
          <strong>{bdt(data.stats.totalUniGoIncome, lang)}</strong>
        </div>
        <div className={styles.row}>
          <span>{t("admin.wallet.totalFeeRevenue")}</span>
          <strong>{bdt(data.stats.totalFeeRevenue, lang)}</strong>
        </div>
        <div className={styles.row}>
          <span>{t("admin.wallet.netPenaltyRevenue")}</span>
          <strong>{bdt(data.stats.netPenaltyRevenue, lang)}</strong>
        </div>
        <div className={styles.row}>
          <span>{t("admin.wallet.totalUserBalances")}</span>
          <strong>{bdt(data.stats.totalUserBalances, lang)}</strong>
        </div>
        <div className={styles.row}>
          <span>
            Ride / Carpool / Food / Service
          </span>
          <strong>
            {bdt(data.sectorTotals.RIDE.revenue, lang)} / {bdt(data.sectorTotals.CARPOOL.revenue, lang)} /{" "}
            {bdt(data.sectorTotals.FOOD.revenue, lang)} / {bdt(data.sectorTotals.SERVICE.revenue, lang)}
          </strong>
        </div>
      </div>
    </Section>
  );
}

function WalletSettingsForm({ initial, onSaved }: { initial: WalletSettings; onSaved: () => Promise<void> }) {
  const { t } = useTranslation();
  const [form, setForm] = useState<WalletSettings>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const setNum = (key: keyof WalletSettings) => (value: string) =>
    setForm((prev) => ({ ...prev, [key]: Number(value) || 0 }));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await adminUpdateWalletSettings(form);
      setNotice(t("admin.wallet.settingsSaved"));
      await onSaved();
    } catch (failure) {
      setError(adminError(failure, t));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section title={t("admin.wallet.settingsTitle")}>
      <form onSubmit={(e) => void save(e)} className={styles.stack}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
          <TextField label="Min Balance (৳)" type="number" value={String(form.minBalance)} onChange={setNum("minBalance")} />
          <TextField label="Ride Fee %" type="number" value={String(form.rideFeePercent)} onChange={setNum("rideFeePercent")} />
          <TextField label="Ride Min / Max (৳)" type="number" value={String(form.rideFeeMax)} onChange={setNum("rideFeeMax")} />
          <TextField label="Carpool Lock (৳)" type="number" value={String(form.carpoolLockFee)} onChange={setNum("carpoolLockFee")} />
          <TextField label="Carpool Monthly %" type="number" value={String(form.carpoolMonthlyPercent)} onChange={setNum("carpoolMonthlyPercent")} />
          <TextField label="Food Delivery Fee %" type="number" value={String(form.foodFeePercent)} onChange={setNum("foodFeePercent")} />
          <TextField label="Service Fee %" type="number" value={String(form.serviceFeePercent)} onChange={setNum("serviceFeePercent")} />
          <TextField label="Late Cancel Penalty (৳)" type="number" value={String(form.lateCancelPenalty)} onChange={setNum("lateCancelPenalty")} />
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.9rem" }}>
          <input
            type="checkbox"
            checked={form.demoEnabled}
            onChange={(e) => setForm((prev) => ({ ...prev, demoEnabled: e.target.checked }))}
          />
          {t("admin.wallet.demoToggle")}
        </label>
        {error && <FormAlert>{error}</FormAlert>}
        {notice && <FormAlert tone="success">{notice}</FormAlert>}
        <div>
          <button type="submit" className={buttonStyles.primary} disabled={saving}>
            {t("admin.wallet.saveSettings")}
          </button>
        </div>
      </form>
    </Section>
  );
}
