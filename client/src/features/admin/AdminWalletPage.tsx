import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { FormAlert, TextField } from "../../components/form";
import { buttonStyles, PageHeader, Section } from "../../components/ui";
import { taka } from "../ride/RideCard";
import {
  adminApproveWalletTopup,
  adminCreateWalletSettlement,
  adminGetWalletOverview,
  adminListWalletTopups,
  adminListWalletTransactions,
  adminRejectWalletTopup,
  adminUpdateWalletSettings,
  type AdminTopupRow,
  type AdminWalletOverview,
  type SettlementMethod,
  type WalletSector,
  type WalletSettings,
  type WalletTransactionsPage,
  type WalletTxType,
} from "../wallet/wallet-api";
import { adminError, formatDateTime, Loaded, Pager, SelectField, useAdminRole, useLoad } from "./admin-ui";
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

              <SettlementSection
                data={data}
                lang={lang}
                canSettle={role === "SUPER_ADMIN"}
                onSettled={reload}
              />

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

              <AdminTransactionsSection lang={lang} refreshSignal={data.recentTransactions.length + data.stats.totalUserBalances} />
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
          <span>{t("admin.wallet.todayAndMonthIncome")}</span>
          <strong>
            {bdt(data.stats.todayIncome, lang)} / {bdt(data.stats.monthIncome, lang)}
          </strong>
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
          <span>{t("admin.wallet.alreadyWithdrawn")}</span>
          <strong>{bdt(data.stats.totalWithdrawn, lang)}</strong>
        </div>
        <div className={styles.row}>
          <span>{t("admin.wallet.availableToWithdraw")}</span>
          <strong>{bdt(data.stats.availableToWithdraw, lang)}</strong>
        </div>
        <div className={styles.row}>
          <span>{t("admin.wallet.totalUserBalances")}</span>
          <strong>{bdt(data.stats.totalUserBalances, lang)}</strong>
        </div>
        <div className={styles.row}>
          <span>{t("admin.wallet.realTopupsTotal")}</span>
          <strong>{bdt(data.stats.realTopupsTotal, lang)}</strong>
        </div>
        {data.stats.demoCreditsNet !== 0 && (
          <div className={styles.row}>
            <span>{t("admin.wallet.demoCreditsNet")}</span>
            <strong>{bdt(data.stats.demoCreditsNet, lang)}</strong>
          </div>
        )}
        <div className={styles.row}>
          <span>Ride / Carpool / Food / Service</span>
          <strong>
            {bdt(data.sectorTotals.RIDE.revenue, lang)} / {bdt(data.sectorTotals.CARPOOL.revenue, lang)} /{" "}
            {bdt(data.sectorTotals.FOOD.revenue, lang)} / {bdt(data.sectorTotals.SERVICE.revenue, lang)}
          </strong>
        </div>
      </div>
      <p className={styles.muted} style={{ marginTop: 10 }}>
        {t("admin.wallet.accountingNote")}
      </p>
    </Section>
  );
}

function SettlementSection({
  data,
  lang,
  canSettle,
  onSettled,
}: {
  data: AdminWalletOverview;
  lang: string;
  canSettle: boolean;
  onSettled: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const available = data.stats.availableToWithdraw;
  const [amount, setAmount] = useState(available > 0 ? String(available) : "");
  const [method, setMethod] = useState<SettlementMethod>("BKASH");
  const [destination, setDestination] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setAmount(available > 0 ? String(available) : "");
  }, [available]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setError(t("admin.wallet.settlementAmountInvalid"));
      return;
    }
    if (numAmount > available) {
      setError(t("admin.wallet.settlementExceeds", { available: bdt(available, lang) }));
      return;
    }
    if (destination.trim().length < 4) {
      setError(t("admin.wallet.settlementDestinationRequired"));
      return;
    }

    setSaving(true);
    try {
      await adminCreateWalletSettlement({
        amount: numAmount,
        method,
        destination: destination.trim(),
        reference: reference.trim() || undefined,
        note: note.trim() || undefined,
      });
      setNotice(t("admin.wallet.settlementSaved"));
      setReference("");
      setNote("");
      await onSettled();
    } catch (failure) {
      setError(adminError(failure, t));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section title={t("admin.wallet.settlementsTitle")}>
      {canSettle && (
        <form onSubmit={(e) => void submit(e)} className={styles.stack} style={{ marginBottom: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
            <TextField
              label={t("admin.wallet.settlementAmount")}
              type="number"
              value={amount}
              onChange={setAmount}
              placeholder={String(available)}
            />
            <SelectField
              label={t("admin.wallet.settlementMethod")}
              value={method}
              onChange={(value) => setMethod(value as SettlementMethod)}
              options={[
                { value: "BKASH", label: "bKash" },
                { value: "NAGAD", label: "Nagad" },
                { value: "BANK", label: t("admin.wallet.bankTransfer") },
              ]}
            />
            <TextField
              label={t("admin.wallet.settlementDestination")}
              value={destination}
              onChange={setDestination}
              placeholder="017XXXXXXXX / Bank A/C"
            />
            <TextField
              label={t("admin.wallet.settlementReference")}
              value={reference}
              onChange={setReference}
              placeholder="TrxID / Ref (optional)"
            />
            <TextField
              label={t("admin.wallet.settlementNote")}
              value={note}
              onChange={setNote}
              placeholder="Monthly revenue payout"
            />
          </div>
          {error && <FormAlert>{error}</FormAlert>}
          {notice && <FormAlert tone="success">{notice}</FormAlert>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button type="submit" className={buttonStyles.primary} disabled={saving || available <= 0}>
              {t("admin.wallet.recordSettlement")}
            </button>
            {available > 0 && (
              <button
                type="button"
                className={buttonStyles.secondary}
                disabled={saving}
                onClick={() => setAmount(String(available))}
              >
                {t("admin.wallet.fillAvailable", { amount: bdt(available, lang) })}
              </button>
            )}
            {available <= 0 && <span className={styles.muted}>{t("admin.wallet.nothingToWithdraw")}</span>}
          </div>
        </form>
      )}

      {data.recentSettlements.length === 0 ? (
        <p className={styles.muted}>{t("admin.wallet.noSettlements")}</p>
      ) : (
        <ul className={styles.list}>
          {data.recentSettlements.map((s) => (
            <li key={s.id} className={styles.row} style={{ flexWrap: "wrap", gap: 8 }}>
              <div>
                <strong>
                  {s.method} · {s.destination}
                </strong>
                <div className={styles.muted}>
                  {formatDateTime(s.createdAt, lang)} · {s.settledByName}
                  {s.reference ? ` · Ref: ${s.reference}` : ""}
                  {s.note ? ` · ${s.note}` : ""}
                </div>
              </div>
              <strong>-{bdt(s.amount, lang)}</strong>
            </li>
          ))}
        </ul>
      )}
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
          <TextField label="Ride Min Fee (৳)" type="number" value={String(form.rideFeeMin)} onChange={setNum("rideFeeMin")} />
          <TextField label="Ride Max Fee (৳)" type="number" value={String(form.rideFeeMax)} onChange={setNum("rideFeeMax")} />
          <TextField label="Carpool Lock (৳)" type="number" value={String(form.carpoolLockFee)} onChange={setNum("carpoolLockFee")} />
          <TextField label="Carpool Monthly %" type="number" value={String(form.carpoolMonthlyPercent)} onChange={setNum("carpoolMonthlyPercent")} />
          <TextField label="Food Delivery Fee %" type="number" value={String(form.foodFeePercent)} onChange={setNum("foodFeePercent")} />
          <TextField label="Food Min Fee (৳)" type="number" value={String(form.foodFeeMin)} onChange={setNum("foodFeeMin")} />
          <TextField label="Service Fee %" type="number" value={String(form.serviceFeePercent)} onChange={setNum("serviceFeePercent")} />
          <TextField label="Service Min Fee (৳)" type="number" value={String(form.serviceFeeMin)} onChange={setNum("serviceFeeMin")} />
          <TextField label="Service Max Fee (৳)" type="number" value={String(form.serviceFeeMax)} onChange={setNum("serviceFeeMax")} />
          <TextField label="Late Cancel Penalty (৳)" type="number" value={String(form.lateCancelPenalty)} onChange={setNum("lateCancelPenalty")} />
          <TextField label="Late Cancel User Share (৳)" type="number" value={String(form.lateCancelUserShare)} onChange={setNum("lateCancelUserShare")} />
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

const ADMIN_TX_TYPES: WalletTxType[] = [
  "TOPUP",
  "PLATFORM_FEE",
  "PENALTY",
  "COMPENSATION",
  "ADMIN_ADJUST",
  "DEMO_ADD",
  "DEMO_SUBTRACT",
];

const ADMIN_SECTORS: WalletSector[] = ["RIDE", "CARPOOL", "FOOD", "SERVICE"];

function AdminTransactionsSection({ lang, refreshSignal }: { lang: string; refreshSignal: number }) {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const [month, setMonth] = useState("");
  const [date, setDate] = useState("");
  const [type, setType] = useState<WalletTxType | "">("");
  const [sector, setSector] = useState<WalletSector | "">("");
  const [txData, setTxData] = useState<WalletTransactionsPage | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminListWalletTransactions({
        page,
        pageSize: 10,
        month: date ? undefined : month || undefined,
        date: date || undefined,
        type: type || undefined,
        sector: sector || undefined,
      });
      setTxData(res);
    } catch {
      setTxData(null);
    } finally {
      setLoading(false);
    }
  }, [page, month, date, type, sector]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const hasFilters = Boolean(month || date || type || sector);
  const anyOption = { value: "", label: t("activity.filters.all") };

  return (
    <Section title={t("admin.wallet.recentTitle")}>
      <div className={styles.stack}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, alignItems: "end" }}>
          <TextField
            label={t("wallet.history.month")}
            type="month"
            value={month}
            onChange={(value) => {
              setMonth(value);
              setDate("");
              setPage(1);
            }}
          />
          <TextField
            label={t("wallet.history.date")}
            type="date"
            value={date}
            onChange={(value) => {
              setDate(value);
              if (value) setMonth(value.slice(0, 7));
              setPage(1);
            }}
          />
          <SelectField
            label={t("wallet.history.type")}
            value={type}
            onChange={(value) => {
              setType(value as WalletTxType | "");
              setPage(1);
            }}
            options={[anyOption, ...ADMIN_TX_TYPES.map((item) => ({ value: item, label: t(`wallet.txType.${item}`) }))]}
          />
          <SelectField
            label={t("activity.featureFilter")}
            value={sector}
            onChange={(value) => {
              setSector(value as WalletSector | "");
              setPage(1);
            }}
            options={[anyOption, ...ADMIN_SECTORS.map((item) => ({ value: item, label: item }))]}
          />
          {hasFilters && (
            <button
              type="button"
              className={buttonStyles.secondary}
              onClick={() => {
                setMonth("");
                setDate("");
                setType("");
                setSector("");
                setPage(1);
              }}
            >
              {t("wallet.history.clearFilters")}
            </button>
          )}
        </div>

        {txData && txData.total > 0 && (
          <div className={styles.row} style={{ flexWrap: "wrap", gap: 8 }}>
            <span className={styles.muted}>
              {t("wallet.history.count", { count: txData.total })}
            </span>
            <span style={{ display: "inline-flex", gap: 12, fontWeight: 700 }}>
              <span style={{ color: "#059669" }}>+{bdt(txData.summary.totalCredits, lang)}</span>
              <span style={{ color: "#e11d48" }}>-{bdt(txData.summary.totalDebits, lang)}</span>
            </span>
          </div>
        )}

        {loading && !txData ? (
          <p className={styles.muted}>{t("admin.loading")}</p>
        ) : !txData || txData.items.length === 0 ? (
          <p className={styles.muted}>{hasFilters ? t("wallet.history.emptyFiltered") : t("wallet.history.empty")}</p>
        ) : (
          <>
            <ul className={styles.list}>
              {txData.items.map((tx) => (
                <li key={tx.id} className={styles.row} style={{ flexWrap: "wrap", gap: 8 }}>
                  <div>
                    <strong>{tx.userName ?? "User"}</strong> — {tx.note ?? t(`wallet.txType.${tx.type}`)}
                    {tx.sector ? ` (${tx.sector})` : ""}
                    <div className={styles.muted}>
                      {t(`wallet.txType.${tx.type}`)} · {formatDateTime(tx.createdAt, lang)} ·{" "}
                      {t("wallet.history.after", { balance: bdt(tx.balanceAfter, lang) })}
                    </div>
                  </div>
                  <strong style={{ color: tx.amount >= 0 ? "#059669" : "#e11d48" }}>
                    {tx.amount >= 0 ? `+${bdt(tx.amount, lang)}` : `-${bdt(Math.abs(tx.amount), lang)}`}
                  </strong>
                </li>
              ))}
            </ul>
            <Pager page={txData.page} pageSize={txData.pageSize} total={txData.total} onPage={setPage} />
          </>
        )}
      </div>
    </Section>
  );
}
