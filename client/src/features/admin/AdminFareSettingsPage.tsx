import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { FormAlert, TextField } from "../../components/form";
import { buttonStyles, PageHeader, Section } from "../../components/ui";
import { adminApi, type FareSettings } from "./admin-api";
import { adminError, formatDateTime, Loaded, useLoad } from "./admin-ui";
import styles from "./admin.module.css";

// Fare Settings (Super Admin, B3a): configurable two-tier distance-based fare
// system behind automatic ride fares. New settings apply from now; older ones stay as history.
function FareSettingsContent({ data, reload }: { data: FareSettings; reload: () => Promise<void> }) {
  const { t, i18n } = useTranslation();
  const defaults = data.defaultSettings ?? {
    distanceThresholdKm: 5,
    rateBelowOrEqual: data.defaultRate ?? 15,
    rateAbove: data.defaultRate ?? 15,
  };
  const active = data.currentSettings ?? defaults;
  const rateLimits = data.limits.ratePerKm ?? { min: data.limits.min, max: data.limits.max };
  const thresholdLimits = data.limits.distanceThresholdKm ?? { min: 0.1, max: 500 };

  const [threshold, setThreshold] = useState(String(active.distanceThresholdKm));
  const [rateBelow, setRateBelow] = useState(String(active.rateBelowOrEqual));
  const [rateAbove, setRateAbove] = useState(String(active.rateAbove));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const parsedThreshold = Number(threshold);
  const parsedRateBelow = Number(rateBelow);
  const parsedRateAbove = Number(rateAbove);
  const validPreview =
    Number.isFinite(parsedThreshold) &&
    parsedThreshold > 0 &&
    Number.isFinite(parsedRateBelow) &&
    parsedRateBelow > 0 &&
    Number.isFinite(parsedRateAbove) &&
    parsedRateAbove > 0;

  const canSubmit = Boolean(threshold && rateBelow && rateAbove);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const updated = await adminApi.setFareSettings({
        distanceThresholdKm: Number(threshold),
        rateBelowOrEqual: Number(rateBelow),
        rateAbove: Number(rateAbove),
      });
      if (updated.currentSettings) {
        setThreshold(String(updated.currentSettings.distanceThresholdKm));
        setRateBelow(String(updated.currentSettings.rateBelowOrEqual));
        setRateAbove(String(updated.currentSettings.rateAbove));
      }
      setNotice(t("admin.fares.saved"));
      await reload();
    } catch (failure) {
      setError(adminError(failure, t));
    }
  };

  const exampleBelowDist = validPreview ? Math.round(parsedThreshold * 100) / 100 : 5;
  const exampleAboveDist = validPreview ? Math.round((parsedThreshold + 1) * 100) / 100 : 6;

  return (
    <>
      <Section title={t("admin.fares.current")}>
        <p>
          {data.currentSettings === null || data.current === null
            ? t("admin.fares.defaultRate", {
                threshold: defaults.distanceThresholdKm,
                rateBelow: defaults.rateBelowOrEqual,
                rateAbove: defaults.rateAbove,
              })
            : t("admin.fares.summary", {
                threshold: active.distanceThresholdKm,
                rateBelow: active.rateBelowOrEqual,
                rateAbove: active.rateAbove,
              })}
        </p>
        <form className={styles.stack} onSubmit={(event) => void save(event)} noValidate>
          <div className={styles.row}>
            <TextField
              label={t("admin.fares.threshold")}
              type="number"
              inputMode="decimal"
              min={thresholdLimits.min}
              max={thresholdLimits.max}
              step="0.01"
              value={threshold}
              onChange={setThreshold}
              hint={t("admin.fares.thresholdHint", { min: thresholdLimits.min, max: thresholdLimits.max })}
            />
            <TextField
              label={t("admin.fares.rateBelow")}
              type="number"
              inputMode="decimal"
              min={rateLimits.min}
              max={rateLimits.max}
              step="0.01"
              value={rateBelow}
              onChange={setRateBelow}
              hint={t("admin.fares.hint", { min: rateLimits.min, max: rateLimits.max })}
            />
            <TextField
              label={t("admin.fares.rateAbove")}
              type="number"
              inputMode="decimal"
              min={rateLimits.min}
              max={rateLimits.max}
              step="0.01"
              value={rateAbove}
              onChange={setRateAbove}
              hint={t("admin.fares.hint", { min: rateLimits.min, max: rateLimits.max })}
            />
          </div>
          {validPreview && (
            <div className={styles.muted}>
              <div>{t("admin.fares.previewRuleBelow", { threshold: parsedThreshold, rate: parsedRateBelow })}</div>
              <div>{t("admin.fares.previewRuleAbove", { threshold: parsedThreshold, rate: parsedRateAbove })}</div>
              <div>
                {t("admin.fares.previewExample", {
                  d1: exampleBelowDist,
                  f1: Math.round(exampleBelowDist * parsedRateBelow),
                  d2: exampleAboveDist,
                  f2: Math.round(exampleAboveDist * parsedRateAbove),
                })}
              </div>
            </div>
          )}
          <div>
            <button type="submit" className={buttonStyles.primary} disabled={!canSubmit}>
              {t("admin.fares.save")}
            </button>
          </div>
        </form>
        {error && <FormAlert>{error}</FormAlert>}
        {notice && <FormAlert tone="success">{notice}</FormAlert>}
      </Section>
      <Section title={t("admin.fares.history")}>
        {data.history.length === 0 ? (
          <p className={styles.muted}>{t("admin.fares.none")}</p>
        ) : (
          <ul className={styles.list}>
            {data.history.map((row) => {
              const rowThreshold = row.distanceThresholdKm ?? defaults.distanceThresholdKm;
              const rowBelow = row.rateBelowOrEqual ?? row.ratePerKm;
              const rowAbove = row.rateAbove ?? row.ratePerKm;
              return (
                <li key={row.id} className={styles.row}>
                  <span>
                    {t("admin.fares.summary", {
                      threshold: rowThreshold,
                      rateBelow: rowBelow,
                      rateAbove: rowAbove,
                    })}
                  </span>
                  <span className={styles.muted}>{formatDateTime(row.effectiveFrom, i18n.language)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </>
  );
}

export function AdminFareSettingsPage() {
  const { t } = useTranslation();
  const { state, reload } = useLoad(adminApi.fareSettings, []);

  return (
    <>
      <PageHeader title={t("admin.nav.fareSettings")} />
      <div className={styles.stack}>
        <Loaded state={state} reload={reload}>
          {(data) => <FareSettingsContent data={data} reload={reload} />}
        </Loaded>
      </div>
    </>
  );
}
