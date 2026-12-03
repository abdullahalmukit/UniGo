import { Coins, Route as RouteIcon } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import { DateTimeInput } from "../../components/DateTimeInput";
import formStyles from "../../components/form.module.css";
import { FormAlert, SubmitButton, TextField } from "../../components/form";
import { RouteMapPicker } from "../../components/RouteMapPicker";
import { useToast } from "../../components/toast";
import { buttonStyles } from "../../components/ui";
import { fromDhakaInput, toDhakaInput } from "../../lib/dates";
import { formErrors, type FormErrors } from "../../lib/errors";
import { SkeletonList, SubPageHeader } from "../account/SubPage";
import { setRiderActive } from "../rider/rider-api";
import {
  createOffer,
  createRequest,
  estimateFare,
  getOffer,
  getRequest,
  updateOffer,
  updateRequest,
  type FareEstimate,
  type Place,
  type RideOffer,
  type RideRequest,
} from "./ride-api";
import { useRideConfig, useRiderStatus } from "./ride-hooks";
import { SubAreaField } from "./Pickers";
import { WalletActionPreview } from "../wallet/WalletNotice";
import { taka } from "./RideCard";
import styles from "./ride.module.css";

const noErrors: FormErrors = { fields: {} };
// An hour from now, rounded up to the picker's 5-minute steps
const inOneHour = () => {
  const step = 5 * 60 * 1000;
  return toDhakaInput(new Date(Math.ceil((Date.now() + 60 * 60 * 1000) / step) * step));
};

// "Create again" (proposal 12.2, B3b-1 Q5): copy everything but the time;
// a sub-area that is no longer active is left empty (addition 2). The
// server checks the open and daily limits again when it is posted.
const activeSubArea = <T extends { isActive?: boolean } | null>(subArea: T) => (subArea && subArea.isActive === false ? null : subArea);

function useTemplate<T>(load: (id: string) => Promise<T>) {
  const [params] = useSearchParams();
  const from = params.get("from");
  const [template, setTemplate] = useState<T | null | undefined>(from ? undefined : null);
  useEffect(() => {
    if (from) load(from).then(setTemplate).catch(() => setTemplate(null));
  }, [from, load]);
  return template;
}

const loadRequestTemplate = (id: string) => getRequest(id).then((r) => r.request);
const loadOfferTemplate = (id: string) => getOffer(id).then((r) => r.offer);

const samePoint = (a: Place, b: Place) => Math.abs(a.lat - b.lat) <= 1e-5 && Math.abs(a.lng - b.lng) <= 1e-5;

type FareState =
  | { status: "idle"; estimate: null }
  | { status: "loading"; estimate: null }
  | { status: "ready"; estimate: FareEstimate }
  | { status: "error"; estimate: null; reason: "same" | "route" };

// Automatic fare calculation from the actual driving route distance.
// Recalculates whenever pickup or destination changes; blocks submission on failure.
function useAutomaticFare(pickup: Place | null, destination: Place | null): FareState {
  const [state, setState] = useState<FareState>({ status: "idle", estimate: null });

  useEffect(() => {
    if (!pickup || !destination) {
      setState({ status: "idle", estimate: null });
      return;
    }
    if (samePoint(pickup, destination)) {
      setState({ status: "error", estimate: null, reason: "same" });
      return;
    }
    let cancelled = false;
    setState({ status: "loading", estimate: null });
    estimateFare(pickup, destination).then(
      (value) => {
        if (cancelled) return;
        if (value.suggested === null || value.distanceKm === null) {
          setState({ status: "error", estimate: null, reason: "route" });
        } else {
          setState({ status: "ready", estimate: value });
        }
      },
      () => {
        if (!cancelled) setState({ status: "error", estimate: null, reason: "route" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [pickup?.lat, pickup?.lng, destination?.lat, destination?.lng]);

  return state;
}

function CalculatedFareBox({ fare, perSeat }: { fare: FareState; perSeat: boolean }) {
  const { t, i18n } = useTranslation();
  if (fare.status === "idle") return null;
  if (fare.status === "loading") {
    return (
      <div className={styles.fareBox} role="status" aria-live="polite">
        <Coins aria-hidden size={18} />
        <span>{t("ride.form.calculatingFare")}</span>
      </div>
    );
  }
  if (fare.status === "error") {
    return (
      <FormAlert>
        {t(fare.reason === "same" ? "ride.form.sameLocation" : "ride.form.routeCalcFailed")}
      </FormAlert>
    );
  }
  return (
    <div className={styles.fareBox} aria-live="polite">
      <div className={styles.fareTop}>
        <span className={styles.fareLabel}>
          <Coins aria-hidden size={18} />
          {t(perSeat ? "ride.form.autoFarePerSeatLabel" : "ride.form.autoFareLabel")}
        </span>
        <strong className={styles.fareValue}>
          ৳{taka(fare.estimate.suggested!, i18n.language)} BDT
          {perSeat ? ` / ${t("ride.form.seatUnit")}` : ""}
        </strong>
      </div>
      <div className={styles.fareMeta}>
        <span>
          <RouteIcon aria-hidden size={14} /> {t("ride.distance", { km: taka(fare.estimate.distanceKm ?? 0, i18n.language) })}
        </span>
        {fare.estimate.ratePerKm !== null && (
          <span>
            {fare.estimate.distanceKm !== null &&
            fare.estimate.distanceThresholdKm !== undefined &&
            fare.estimate.rateBelowOrEqual !== undefined &&
            fare.estimate.rateAbove !== undefined &&
            fare.estimate.rateBelowOrEqual !== fare.estimate.rateAbove
              ? t("ride.form.ratePerKmTierNote", {
                  rate: taka(fare.estimate.ratePerKm, i18n.language),
                  tier:
                    fare.estimate.distanceKm <= fare.estimate.distanceThresholdKm
                      ? t("ride.form.rateTierBelow", { threshold: taka(fare.estimate.distanceThresholdKm, i18n.language) })
                      : t("ride.form.rateTierAbove", { threshold: taka(fare.estimate.distanceThresholdKm, i18n.language) }),
                })
              : t("ride.form.ratePerKmNote", { rate: taka(fare.estimate.ratePerKm, i18n.language) })}
          </span>
        )}
        <span>{t("ride.form.autoFareNote")}</span>
      </div>
    </div>
  );
}

function NotesField({ value, onChange, max }: { value: string; onChange: (value: string) => void; max: number }) {
  const { t } = useTranslation();
  return (
    <label className={formStyles.field}>
      <span className={formStyles.label}>{t("ride.form.notes")}</span>
      <textarea className={styles.textarea} value={value} maxLength={max} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

// --- Need a Ride (new and edit)

export function RequestFormPage() {
  const { id } = useParams();
  const [existing, setExisting] = useState<RideRequest | null | undefined>(id ? undefined : null);
  useEffect(() => {
    if (id) getRequest(id).then((r) => setExisting(r.request)).catch(() => setExisting(null));
  }, [id]);
  const template = useTemplate(loadRequestTemplate);
  if (existing === undefined || template === undefined) return <SkeletonList rows={4} />;
  if (id && (!existing || !existing.mine || existing.status !== "OPEN")) return <Navigate to={id ? `/ride/requests/${id}` : "/ride"} replace />;
  return <RequestForm existing={existing} template={id ? null : template} />;
}

function RequestForm({ existing, template }: { existing: RideRequest | null; template: RideRequest | null }) {
  const source = existing ?? template;
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const config = useRideConfig();
  const rider = useRiderStatus();
  const [pickup, setPickup] = useState<Place | null>(source?.pickup ?? null);
  const [destination, setDestination] = useState<Place | null>(source?.destination ?? null);
  const [time, setTime] = useState(existing ? toDhakaInput(existing.startTime) : inOneHour());
  const [passengers, setPassengers] = useState(source ? String(source.passengerCount) : "1");
  const [notes, setNotes] = useState(source?.notes ?? "");
  const [subArea, setSubArea] = useState(existing ? existing.subArea : activeSubArea(template?.subArea ?? null));
  const [errors, setErrors] = useState<FormErrors>(noErrors);
  const [busy, setBusy] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);
  const fare = useAutomaticFare(pickup, destination);

  if (!existing && rider === null) return <SkeletonList rows={4} />;

  if (!existing && rider?.canOffer) {
    const turnOffRiderMode = async () => {
      setSwitchingMode(true);
      try {
        await setRiderActive(false);
        toast.show(t("ride.mode.switchedToPassenger"));
      } catch (failure) {
        toast.show(formErrors(failure, t).form ?? t("errors.generic"), "error");
      } finally {
        setSwitchingMode(false);
      }
    };
    return (
      <div className={styles.narrow}>
        <SubPageHeader title={t("ride.needRide")} back="/ride" />
        <FormAlert tone="info">{t("ride.form.riderModeOnForRequest")}</FormAlert>
        <button type="button" className={buttonStyles.primary} disabled={switchingMode} onClick={() => void turnOffRiderMode()}>
          {t("ride.mode.switchToPassenger")}
        </button>
      </div>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const fields: Record<string, string> = {};
    if (!pickup) fields.pickup = t("errors.required");
    if (!destination) fields.destination = t("errors.required");
    if (!subArea) fields.subAreaId = t("errors.required");
    if (Object.keys(fields).length > 0) return setErrors({ fields });
    if (fare.status !== "ready") {
      return setErrors({ fields: {}, form: t("ride.form.routeCalcFailed") });
    }

    const body = {
      pickup: pickup!,
      destination: destination!,
      startTime: fromDhakaInput(time),
      passengerCount: Number(passengers),
      notes: notes.trim() || null,
      subAreaId: subArea!.id,
    };
    setBusy(true);
    setErrors(noErrors);
    try {
      const saved = existing ? await updateRequest(existing.id, body) : await createRequest(body);
      toast.show(existing ? t("ride.form.saved") : t("ride.form.requestCreated"));
      void navigate(`/ride/requests/${saved.request.id}`, { replace: true });
    } catch (failure) {
      setErrors(formErrors(failure, t));
    } finally {
      setBusy(false);
    }
  };

  const routeBlocked = Boolean(pickup && destination && fare.status !== "ready");

  const estimatedFare = fare.status === "ready" ? (fare.estimate.suggested ?? 0) : (source?.offeredAmount ?? 0);

  return (
    <form className={styles.narrow} onSubmit={(event) => void submit(event)} noValidate>
      <SubPageHeader title={existing ? t("ride.form.editRequest") : t("ride.needRide")} back={existing ? `/ride/requests/${existing.id}` : "/ride"} />
      {errors.form && <FormAlert>{errors.form}</FormAlert>}
      <RouteMapPicker
        pickup={pickup}
        destination={destination}
        onChange={(next) => {
          setPickup(next.pickup);
          setDestination(next.destination);
        }}
        pickupError={errors.fields.pickup}
        destinationError={errors.fields.destination}
      />
      <CalculatedFareBox fare={fare} perSeat={false} />
      {template && <FormAlert tone="info">{t("ride.form.copied")}</FormAlert>}
      <DateTimeInput label={t("ride.form.pickupTime")} value={time} onChange={setTime} hint={t("ride.form.timeHint")} error={errors.fields.startTime} />
      <TextField
        label={t("ride.form.passengers")}
        type="number"
        min={config?.passengers.min ?? 1}
        max={config?.passengers.max ?? 4}
        value={passengers}
        onChange={setPassengers}
        error={errors.fields.passengerCount}
      />
      <SubAreaField label={t("ride.subArea.label")} value={subArea} onChange={setSubArea} error={errors.fields.subAreaId} />
      <NotesField value={notes} onChange={setNotes} max={config?.notesMaxLength ?? 500} />
      <WalletActionPreview sector="RIDE" role="TAKER" amount={estimatedFare} />
      <div className={styles.sticky}>
        <SubmitButton busy={busy} disabled={routeBlocked}>
          {existing ? t("ride.form.save") : t("ride.form.postRequest")}
        </SubmitButton>
      </div>
    </form>
  );
}

// --- Offer a Ride (new and edit)

export function OfferFormPage() {
  const { id } = useParams();
  const [existing, setExisting] = useState<RideOffer | null | undefined>(id ? undefined : null);
  useEffect(() => {
    if (id) getOffer(id).then((r) => setExisting(r.offer)).catch(() => setExisting(null));
  }, [id]);
  const template = useTemplate(loadOfferTemplate);
  if (existing === undefined || template === undefined) return <SkeletonList rows={4} />;
  if (id && (!existing || !existing.mine || existing.status === "CLOSED")) return <Navigate to={id ? `/ride/offers/${id}` : "/ride"} replace />;
  return <OfferForm existing={existing} template={id ? null : template} />;
}

function OfferForm({ existing, template }: { existing: RideOffer | null; template: RideOffer | null }) {
  const source = existing ?? template;
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const config = useRideConfig();
  const rider = useRiderStatus();
  // After the first booking only seats can be added (B3a Q3)
  const locked = (existing?.bookings ?? []).some((b) => ["ACCEPTED", "IN_PROGRESS", "DISPUTED"].includes(b.status));
  const [pickup, setPickup] = useState<Place | null>(source?.pickup ?? null);
  const [destination, setDestination] = useState<Place | null>(source?.destination ?? null);
  const [time, setTime] = useState(existing ? toDhakaInput(existing.departureTime) : inOneHour());
  const [vehicleId, setVehicleId] = useState(source?.vehicle.id ?? "");
  const [seats, setSeats] = useState(source ? String(source.totalSeats) : "1");
  const [notes, setNotes] = useState(source?.notes ?? "");
  const [subArea, setSubArea] = useState(existing ? existing.subArea : activeSubArea(template?.subArea ?? null));
  const [errors, setErrors] = useState<FormErrors>(noErrors);
  const [busy, setBusy] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);
  const fare = useAutomaticFare(locked ? null : pickup, locked ? null : destination);

  useEffect(() => {
    // A copied vehicle that is no longer approved is replaced by the first one
    if (rider && !rider.vehicles.some((v) => v.id === vehicleId)) setVehicleId(rider.vehicles[0]?.id ?? "");
  }, [rider, vehicleId]);

  if (!rider) return <SkeletonList rows={4} />;
  if (!existing && !rider.canOffer) {
    const canTurnOn = rider.isVerifiedRider && rider.activeBlocker === null;
    const turnOnRiderMode = async () => {
      setSwitchingMode(true);
      try {
        await setRiderActive(true);
        toast.show(t("rider.nowActive"));
      } catch (failure) {
        toast.show(formErrors(failure, t).form ?? t("errors.generic"), "error");
      } finally {
        setSwitchingMode(false);
      }
    };
    return (
      <div className={styles.narrow}>
        <SubPageHeader title={t("ride.offerRide")} back="/ride" />
        <FormAlert>{t("ride.form.notActiveRider")}</FormAlert>
        {canTurnOn && (
          <button type="button" className={buttonStyles.primary} disabled={switchingMode} onClick={() => void turnOnRiderMode()}>
            {t("ride.mode.switchToRider")}
          </button>
        )}
      </div>
    );
  }
  const vehicle = rider.vehicles.find((v) => v.id === vehicleId);
  const maxSeats = vehicle ? Math.min(vehicle.seatCapacity, vehicle.type === "BIKE" ? 1 : 4) : 4;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!locked) {
      const fields: Record<string, string> = {};
      if (!pickup) fields.pickup = t("errors.required");
      if (!destination) fields.destination = t("errors.required");
      if (!vehicleId) fields.vehicleId = t("errors.required");
      if (Object.keys(fields).length > 0) return setErrors({ fields });
      if (fare.status !== "ready") {
        return setErrors({ fields: {}, form: t("ride.form.routeCalcFailed") });
      }
    }

    const body = locked
      ? { seats: Number(seats) }
      : {
          pickup: pickup!,
          destination: destination!,
          departureTime: fromDhakaInput(time),
          vehicleId,
          seats: Number(seats),
          notes: notes.trim() || null,
          subAreaId: subArea?.id ?? null,
        };
    setBusy(true);
    setErrors(noErrors);
    try {
      const saved = existing ? await updateOffer(existing.id, body) : await createOffer(body as Parameters<typeof createOffer>[0]);
      toast.show(existing ? t("ride.form.saved") : t("ride.form.offerCreated"));
      void navigate(`/ride/offers/${saved.offer.id}`, { replace: true });
    } catch (failure) {
      setErrors(formErrors(failure, t));
    } finally {
      setBusy(false);
    }
  };

  const routeBlocked = !locked && Boolean(pickup && destination && fare.status !== "ready");

  const perSeatFare = fare.status === "ready" ? (fare.estimate.suggested ?? 0) : (source?.farePerSeat ?? 0);

  return (
    <form className={styles.narrow} onSubmit={(event) => void submit(event)} noValidate>
      <SubPageHeader title={existing ? t("ride.form.editOffer") : t("ride.offerRide")} back={existing ? `/ride/offers/${existing.id}` : "/ride"} />
      {errors.form && <FormAlert>{errors.form}</FormAlert>}
      {locked && <FormAlert tone="info">{t("ride.form.lockedHint")}</FormAlert>}
      {template && <FormAlert tone="info">{t("ride.form.copied")}</FormAlert>}
      {!locked && (
        <>
          <RouteMapPicker
            pickup={pickup}
            destination={destination}
            onChange={(next) => {
              setPickup(next.pickup);
              setDestination(next.destination);
            }}
            pickupError={errors.fields.pickup}
            destinationError={errors.fields.destination}
          />
          <CalculatedFareBox fare={fare} perSeat />
          <DateTimeInput label={t("ride.form.departure")} value={time} onChange={setTime} hint={t("ride.form.timeHint")} error={errors.fields.departureTime} />
          <label className={formStyles.field}>
            <span className={formStyles.label}>{t("ride.form.vehicle")}</span>
            <select className={styles.select} value={vehicleId} onChange={(event) => setVehicleId(event.target.value)}>
              {rider.vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {t(`ride.vehicleType.${v.type}`)} · {v.brand} {v.model} · {v.registrationNumber}
                </option>
              ))}
            </select>
            {errors.fields.vehicleId && <p className={formStyles.error}>{errors.fields.vehicleId}</p>}
          </label>
        </>
      )}
      <TextField
        label={t("ride.form.seats")}
        type="number"
        min={locked ? existing?.totalSeats : 1}
        max={maxSeats}
        value={seats}
        onChange={setSeats}
        hint={t("ride.form.seatsHint", { count: maxSeats })}
        error={errors.fields.seats}
      />
      {!locked && (
        <>
          <SubAreaField label={t("ride.subArea.optionalLabel")} value={subArea} optional onChange={setSubArea} error={errors.fields.subAreaId} />
          <NotesField value={notes} onChange={setNotes} max={config?.notesMaxLength ?? 500} />
        </>
      )}
      <div className={styles.sticky}>
        <WalletActionPreview sector="RIDE" role="GIVER" amount={perSeatFare * (Number(seats) || 1)} />
        <SubmitButton busy={busy} disabled={routeBlocked}>
          {existing ? t("ride.form.save") : t("ride.form.postOffer")}
        </SubmitButton>
      </div>
    </form>
  );
}
