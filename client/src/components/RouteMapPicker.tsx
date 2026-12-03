import { ArrowUpDown, Clock, MapPin, Route as RouteIcon, Search } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetchRoute, type LatLng, type Route } from "../lib/map-config";
import { geocoder } from "../lib/nominatim";
import { useDebounced } from "../lib/use-debounced";
import { SEARCH_DEBOUNCE_MS } from "../features/account/rules";
import type { Place } from "../features/ride/ride-api";
import formStyles from "./form.module.css";
import { TextField } from "./form";
import type { RoutePinMode, RouteTarget } from "./RouteMapCanvas";
import { formatDuration, formatKm } from "./trip/TripMap";
import styles from "./RouteMapPicker.module.css";

const RouteMapCanvas = lazy(() => import("./RouteMapCanvas").then((m) => ({ default: m.RouteMapCanvas })));

const roundCoord = (n: number) => Number(n.toFixed(6));
const formatFallbackAddress = (pt: LatLng) => `${pt.lat.toFixed(5)}, ${pt.lng.toFixed(5)}`;

// Unified map-only Pickup & Destination selector:
// - No manual address entry; both locations come strictly from map picks, marker drags, or map search results.
// - Displays two distinct draggable markers and the driving route between them.
export function RouteMapPicker({
  pickup,
  destination,
  onChange,
  pickupError,
  destinationError,
  onRouteStatus,
}: {
  pickup: Place | null;
  destination: Place | null;
  onChange: (next: { pickup: Place | null; destination: Place | null }) => void;
  pickupError?: string;
  destinationError?: string;
  onRouteStatus?: (status: { loading: boolean; failed: boolean; route: Route | null }) => void;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language === "bn" ? "bn" : "en";
  const [activeTarget, setActiveTarget] = useState<RouteTarget>(() => (pickup && !destination ? "destination" : "pickup"));
  const [pinMode, setPinMode] = useState<RoutePinMode>("markers");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ label: string; lat: number; lng: number }[]>([]);
  const [searchFailed, setSearchFailed] = useState(false);
  const [focusPoint, setFocusPoint] = useState<LatLng | null>(null);
  const [route, setRoute] = useState<Route | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeFailed, setRouteFailed] = useState(false);
  const debounced = useDebounced(query, SEARCH_DEBOUNCE_MS);

  const latestRef = useRef({ pickup, destination });
  latestRef.current = { pickup, destination };
  const lookupIds = useRef({ pickup: 0, destination: 0 });
  const onRouteStatusRef = useRef(onRouteStatus);
  onRouteStatusRef.current = onRouteStatus;

  useEffect(() => {
    let cancelled = false;
    if (debounced.trim().length < 3) {
      setResults([]);
      setSearchFailed(false);
      return;
    }
    geocoder
      .search(debounced, language)
      .then((places) => !cancelled && (setResults(places), setSearchFailed(false)))
      .catch(() => !cancelled && setSearchFailed(true));
    return () => {
      cancelled = true;
    };
  }, [debounced, language]);

  // Fetch route geometry & summary whenever both markers are set
  useEffect(() => {
    if (!pickup || !destination) {
      setRoute(null);
      setRouteLoading(false);
      setRouteFailed(false);
      onRouteStatusRef.current?.({ loading: false, failed: false, route: null });
      return;
    }
    let cancelled = false;
    setRouteLoading(true);
    setRouteFailed(false);
    onRouteStatusRef.current?.({ loading: true, failed: false, route: null });
    fetchRoute(pickup, destination).then(
      (value) => {
        if (cancelled) return;
        setRoute(value);
        setRouteLoading(false);
        const failed = value === null;
        setRouteFailed(failed);
        onRouteStatusRef.current?.({ loading: false, failed, route: value });
      },
      () => {
        if (cancelled) return;
        setRoute(null);
        setRouteLoading(false);
        setRouteFailed(true);
        onRouteStatusRef.current?.({ loading: false, failed: true, route: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [pickup?.lat, pickup?.lng, destination?.lat, destination?.lng]);

  const applyPlace = useCallback(
    (target: RouteTarget, place: Place) => {
      const current = latestRef.current;
      const next = target === "pickup" ? { pickup: place, destination: current.destination } : { pickup: current.pickup, destination: place };
      latestRef.current = next;
      onChange(next);
      if (target === "pickup" && !current.destination) {
        setActiveTarget("destination");
      }
    },
    [onChange],
  );

  const handleMapPick = useCallback(
    (target: RouteTarget, point: LatLng) => {
      const lat = roundCoord(point.lat);
      const lng = roundCoord(point.lng);
      const id = ++lookupIds.current[target];
      const fallback = formatFallbackAddress({ lat, lng });
      applyPlace(target, { address: fallback, lat, lng });
      setFocusPoint({ lat, lng });

      geocoder
        .reverse(lat, lng, language)
        .then((name) => {
          if (id !== lookupIds.current[target] || !name) return;
          const current = latestRef.current;
          const targetPlace = target === "pickup" ? current.pickup : current.destination;
          if (!targetPlace || targetPlace.lat !== lat || targetPlace.lng !== lng) return;
          const next =
            target === "pickup"
              ? { pickup: { address: name, lat, lng }, destination: current.destination }
              : { pickup: current.pickup, destination: { address: name, lat, lng } };
          latestRef.current = next;
          onChange(next);
        })
        .catch(() => undefined);
    },
    [applyPlace, language, onChange],
  );

  const chooseSearchResult = (place: { label: string; lat: number; lng: number }) => {
    const lat = roundCoord(place.lat);
    const lng = roundCoord(place.lng);
    lookupIds.current[activeTarget] += 1;
    applyPlace(activeTarget, { address: place.label, lat, lng });
    setFocusPoint({ lat, lng });
    setResults([]);
    setQuery("");
  };

  const swap = () => {
    if (!pickup || !destination) return;
    onChange({ pickup: destination, destination: pickup });
  };

  return (
    <section className={styles.card} aria-label={t("ride.routeMap.title")}>
      <div className={styles.headerRow}>
        <div>
          <h2 className={styles.title}>{t("ride.routeMap.title")}</h2>
          <p className={styles.hint}>{t("ride.routeMap.hint")}</p>
        </div>
        {pickup && destination && (
          <button type="button" className={styles.swapBtn} onClick={swap}>
            <ArrowUpDown aria-hidden size={14} /> {t("ride.routeMap.swap")}
          </button>
        )}
      </div>

      <div className={styles.points}>
        <button
          type="button"
          className={`${styles.pointButton} ${activeTarget === "pickup" ? styles.pointActive : ""} ${pickupError ? styles.pointError : ""}`}
          onClick={() => {
            setActiveTarget("pickup");
            if (pickup) setFocusPoint({ lat: pickup.lat, lng: pickup.lng });
          }}
          aria-pressed={activeTarget === "pickup"}
        >
          <span className={styles.dotPickup} aria-hidden>
            P
          </span>
          <span className={styles.pointBody}>
            <span className={styles.pointLabel}>
              <span>{t("ride.pickup")}</span>
              {activeTarget === "pickup" && <span className={styles.activeBadge}>{t("ride.routeMap.selecting")}</span>}
            </span>
            {pickup ? (
              <>
                <span className={styles.pointAddress}>{pickup.address}</span>
                <span className={styles.pointCoords}>
                  {pickup.lat.toFixed(5)}, {pickup.lng.toFixed(5)}
                </span>
              </>
            ) : (
              <span className={styles.pointPlaceholder}>{t("ride.routeMap.pickPickup")}</span>
            )}
          </span>
        </button>
        {pickupError && <p className={formStyles.error}>{pickupError}</p>}

        <button
          type="button"
          className={`${styles.pointButton} ${activeTarget === "destination" ? styles.pointActive : ""} ${destinationError ? styles.pointError : ""}`}
          onClick={() => {
            setActiveTarget("destination");
            if (destination) setFocusPoint({ lat: destination.lat, lng: destination.lng });
          }}
          aria-pressed={activeTarget === "destination"}
        >
          <span className={styles.dotDestination} aria-hidden>
            D
          </span>
          <span className={styles.pointBody}>
            <span className={styles.pointLabel}>
              <span>{t("ride.destination")}</span>
              {activeTarget === "destination" && <span className={styles.activeBadge}>{t("ride.routeMap.selecting")}</span>}
            </span>
            {destination ? (
              <>
                <span className={styles.pointAddress}>{destination.address}</span>
                <span className={styles.pointCoords}>
                  {destination.lat.toFixed(5)}, {destination.lng.toFixed(5)}
                </span>
              </>
            ) : (
              <span className={styles.pointPlaceholder}>{t("ride.routeMap.pickDestination")}</span>
            )}
          </span>
        </button>
        {destinationError && <p className={formStyles.error}>{destinationError}</p>}
      </div>

      <TextField
        label={t(activeTarget === "pickup" ? "ride.routeMap.searchPickup" : "ride.routeMap.searchDestination")}
        value={query}
        onChange={setQuery}
        placeholder={t("addresses.searchPlaceholder")}
        type="search"
        autoComplete="off"
        trailing={<Search aria-hidden size={18} />}
        hint={searchFailed ? t("errors.GEO_UNAVAILABLE") : undefined}
      />

      {results.length > 0 && (
        <ul className={styles.results} aria-label={t("addresses.results")}>
          {results.map((place) => (
            <li key={`${place.lat},${place.lng}`}>
              <button type="button" className={styles.result} onClick={() => chooseSearchResult(place)}>
                <MapPin aria-hidden size={16} />
                <span>{place.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className={styles.modeToggle} role="group" aria-label={t("ride.routeMap.pinModeLabel")}>
        <button
          type="button"
          className={`${styles.modeBtn} ${pinMode === "markers" ? styles.modeBtnActive : ""}`}
          aria-pressed={pinMode === "markers"}
          onClick={() => setPinMode("markers")}
        >
          {t("ride.routeMap.modeMarkers")}
        </button>
        <button
          type="button"
          className={`${styles.modeBtn} ${pinMode === "center" ? styles.modeBtnActive : ""}`}
          aria-pressed={pinMode === "center"}
          onClick={() => setPinMode("center")}
        >
          {t("ride.routeMap.modeCenter")}
        </button>
      </div>

      <Suspense fallback={<div className={styles.mapPlaceholder}>{t("app.loading")}</div>}>
        <RouteMapCanvas
          pickup={pickup}
          destination={destination}
          activeTarget={activeTarget}
          pinMode={pinMode}
          focusPoint={focusPoint}
          route={route?.coordinates.length ? route.coordinates : null}
          onPickPoint={handleMapPick}
        />
      </Suspense>

      {pickup && destination && (
        <div className={styles.summary}>
          {routeLoading ? (
            <span>{t("trip.loadingRoute")}</span>
          ) : route ? (
            <>
              <span className={styles.fact}>
                <RouteIcon aria-hidden size={15} />
                {t("trip.distance", { km: formatKm(route.distanceMeters, i18n.language) })}
              </span>
              <span className={styles.fact}>
                <Clock aria-hidden size={15} />
                {t("trip.driveTime", { time: formatDuration(route.durationSeconds, t) })}
              </span>
            </>
          ) : routeFailed ? (
            <span className={formStyles.error}>{t("trip.routeUnavailable")}</span>
          ) : null}
        </div>
      )}
    </section>
  );
}
