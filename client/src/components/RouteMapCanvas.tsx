import { maplibregl } from "./maplibre";
import { LocateFixed } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useTheme } from "../app/theme-provider";
import { mapStyle, type LatLng } from "../lib/map-config";
import { DEFAULT_CENTER } from "./map-types";
import { FullscreenButton } from "./FullscreenButton";
import styles from "./RouteMapPicker.module.css";

// Unified interactive route map canvas (loaded on demand with React.lazy).
// Supports clicking on the map to place the active marker (pickup or destination),
// dragging either marker to adjust it, and rendering the driving route between them.

export type RouteTarget = "pickup" | "destination";
export type RoutePinMode = "markers" | "center";

const createMap = (options: maplibregl.MapOptions) => new maplibregl.Map(options);
const ROUTE_SOURCE = "picker-route";
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function markerElement(kind: RouteTarget, label: string, badge: string) {
  const el = document.createElement("div");
  el.className = kind === "pickup" ? styles.pickupMarker : styles.destinationMarker;
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", label);
  el.title = label;
  const tag = document.createElement("span");
  tag.className = styles.markerBadge;
  tag.textContent = badge;
  el.appendChild(tag);
  return el;
}

export function RouteMapCanvas({
  pickup,
  destination,
  activeTarget,
  pinMode = "markers",
  focusPoint,
  route,
  onPickPoint,
}: {
  pickup: LatLng | null;
  destination: LatLng | null;
  activeTarget: RouteTarget;
  pinMode?: RoutePinMode;
  focusPoint: LatLng | null;
  route: [number, number][] | null;
  onPickPoint: (target: RouteTarget, point: LatLng) => void;
}) {
  const { t } = useTranslation();
  const { resolved } = useTheme();
  const wrapRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const pickupMarkerRef = useRef<maplibregl.Marker | null>(null);
  const destMarkerRef = useRef<maplibregl.Marker | null>(null);
  const activeRef = useRef(activeTarget);
  activeRef.current = activeTarget;
  const pinModeRef = useRef(pinMode);
  pinModeRef.current = pinMode;
  const programmaticMoveRef = useRef(false);
  const onPickRef = useRef(onPickPoint);
  onPickRef.current = onPickPoint;
  const routeRef = useRef(route);
  routeRef.current = route;
  const pickupRef = useRef(pickup);
  pickupRef.current = pickup;
  const destRef = useRef(destination);
  destRef.current = destination;
  const themeRef = useRef(resolved);
  const [ready, setReady] = useState(false);
  const [unsupported, setUnsupported] = useState(false);

  const drawRoute = (instance: maplibregl.Map) => {
    const p = pickupRef.current;
    const d = destRef.current;
    if (!p || !d) {
      if (instance.getLayer("picker-route-line")) instance.removeLayer("picker-route-line");
      if (instance.getLayer("picker-route-casing")) instance.removeLayer("picker-route-casing");
      if (instance.getSource(ROUTE_SOURCE)) instance.removeSource(ROUTE_SOURCE);
      return;
    }
    const coordinates =
      routeRef.current && routeRef.current.length > 1
        ? routeRef.current
        : [
            [p.lng, p.lat],
            [d.lng, d.lat],
          ];
    const data = {
      type: "Feature" as const,
      properties: {},
      geometry: { type: "LineString" as const, coordinates },
    };
    const source = instance.getSource(ROUTE_SOURCE) as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData(data);
      if (instance.getLayer("picker-route-line")) {
        instance.setPaintProperty("picker-route-line", "line-dasharray", routeRef.current ? undefined : [1.5, 2]);
      }
      return;
    }
    instance.addSource(ROUTE_SOURCE, { type: "geojson", data });
    instance.addLayer({
      id: "picker-route-casing",
      type: "line",
      source: ROUTE_SOURCE,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": token("--color-surface") || "#ffffff", "line-width": 8, "line-opacity": 0.9 },
    });
    instance.addLayer({
      id: "picker-route-line",
      type: "line",
      source: ROUTE_SOURCE,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": token("--color-accent") || "#004e7a",
        "line-width": 5,
        ...(routeRef.current ? {} : { "line-dasharray": [1.5, 2] }),
      },
    });
  };

  useEffect(() => {
    if (!containerRef.current) return;
    let cancelled = false;
    let instance: maplibregl.Map | null = null;
    const startCenter = pickup ?? destination ?? DEFAULT_CENTER;

    void mapStyle(themeRef.current).then((style) => {
      if (cancelled || !containerRef.current) return;
      try {
        instance = createMap({
          container: containerRef.current,
          style,
          center: [startCenter.lng, startCenter.lat],
          zoom: pickup || destination ? 14 : 13,
          attributionControl: { compact: true },
        });
      } catch {
        setUnsupported(true);
        return;
      }

      instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");
      instance.on("click", (event) => {
        onPickRef.current(activeRef.current, { lat: event.lngLat.lat, lng: event.lngLat.lng });
      });
      instance.on("moveend", (event) => {
        if (programmaticMoveRef.current) {
          programmaticMoveRef.current = false;
          return;
        }
        if (pinModeRef.current === "center" && (event as { originalEvent?: unknown }).originalEvent) {
          const center = instance!.getCenter();
          onPickRef.current(activeRef.current, { lat: center.lat, lng: center.lng });
        }
      });
      instance.on("style.load", () => drawRoute(instance!));
      instance.once("load", () => setReady(true));
      mapRef.current = instance;
    });

    return () => {
      cancelled = true;
      pickupMarkerRef.current?.remove();
      pickupMarkerRef.current = null;
      destMarkerRef.current?.remove();
      destMarkerRef.current = null;
      instance?.remove();
      mapRef.current = null;
    };
    // Created once per mount; markers, route, theme and focus update below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const instance = mapRef.current;
    if (!instance || resolved === themeRef.current) return;
    themeRef.current = resolved;
    void mapStyle(resolved).then((style) => instance.setStyle(style));
  }, [resolved]);

  // Sync pickup & destination draggable markers
  useEffect(() => {
    const instance = mapRef.current;
    if (!instance) return;

    if (pickup) {
      if (pickupMarkerRef.current) {
        pickupMarkerRef.current.setLngLat([pickup.lng, pickup.lat]);
      } else {
        const marker = new maplibregl.Marker({
          element: markerElement("pickup", t("ride.pickup"), "P"),
          draggable: true,
        })
          .setLngLat([pickup.lng, pickup.lat])
          .addTo(instance);
        marker.on("dragend", () => {
          const { lat, lng } = marker.getLngLat();
          onPickRef.current("pickup", { lat, lng });
        });
        pickupMarkerRef.current = marker;
      }
    } else if (pickupMarkerRef.current) {
      pickupMarkerRef.current.remove();
      pickupMarkerRef.current = null;
    }

    if (destination) {
      if (destMarkerRef.current) {
        destMarkerRef.current.setLngLat([destination.lng, destination.lat]);
      } else {
        const marker = new maplibregl.Marker({
          element: markerElement("destination", t("ride.destination"), "D"),
          draggable: true,
        })
          .setLngLat([destination.lng, destination.lat])
          .addTo(instance);
        marker.on("dragend", () => {
          const { lat, lng } = marker.getLngLat();
          onPickRef.current("destination", { lat, lng });
        });
        destMarkerRef.current = marker;
      }
    } else if (destMarkerRef.current) {
      destMarkerRef.current.remove();
      destMarkerRef.current = null;
    }
  }, [pickup, destination, ready, t]);

  // Draw route and fit bounds when both points or route change (skip auto-fit while panning center pin)
  useEffect(() => {
    const instance = mapRef.current;
    if (!instance || !ready) return;
    drawRoute(instance);
    if (pickup && destination && pinModeRef.current !== "center") {
      const points: [number, number][] =
        route && route.length > 1
          ? route
          : [
              [pickup.lng, pickup.lat],
              [destination.lng, destination.lat],
            ];
      const bounds = points.reduce(
        (box, pt) => box.extend(pt),
        new maplibregl.LngLatBounds(points[0], points[0]),
      );
      programmaticMoveRef.current = true;
      instance.fitBounds(bounds, { padding: 54, maxZoom: 16, duration: 450 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickup?.lat, pickup?.lng, destination?.lat, destination?.lng, route, ready, pinMode]);

  // Fly to a newly focused point (from search, target switch, or locate)
  useEffect(() => {
    const instance = mapRef.current;
    if (!instance || !focusPoint) return;
    if (!(pickup && destination) || pinModeRef.current === "center") {
      programmaticMoveRef.current = true;
      instance.flyTo({ center: [focusPoint.lng, focusPoint.lat], zoom: Math.max(instance.getZoom(), 15), duration: 450 });
    }
  }, [focusPoint, pickup, destination]);

  const locate = () => {
    navigator.geolocation?.getCurrentPosition(
      ({ coords }) => {
        const pt = { lat: coords.latitude, lng: coords.longitude };
        onPickRef.current(activeRef.current, pt);
        if (mapRef.current) {
          programmaticMoveRef.current = true;
          mapRef.current.flyTo({ center: [pt.lng, pt.lat], zoom: 16 });
        }
      },
      () => {},
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  return (
    <div ref={wrapRef} className={styles.mapWrap}>
      <FullscreenButton target={wrapRef} className={styles.expand} />
      {unsupported ? (
        <div className={styles.unsupported}>{t("trip.mapUnsupported")}</div>
      ) : (
        <div ref={containerRef} className={styles.map} role="application" aria-label={t("ride.routeMap.mapLabel")} />
      )}
      {pinMode === "center" && !unsupported && (
        <>
          <div
            aria-hidden
            className={`${styles.centerPinOverlay} ${activeTarget === "pickup" ? styles.centerPinPickup : styles.centerPinDestination}`}
          >
            <span>{activeTarget === "pickup" ? "P" : "D"}</span>
          </div>
          <button
            type="button"
            className={styles.setCenterBtn}
            onClick={() => {
              const center = mapRef.current?.getCenter();
              if (center) onPickRef.current(activeRef.current, { lat: center.lat, lng: center.lng });
            }}
          >
            {t(activeTarget === "pickup" ? "ride.routeMap.setPickupCenter" : "ride.routeMap.setDestCenter")}
          </button>
        </>
      )}
      {"geolocation" in navigator && (
        <button type="button" className={styles.locate} onClick={locate} aria-label={t("addresses.useMyLocation")}>
          <LocateFixed aria-hidden size={20} />
        </button>
      )}
    </div>
  );
}
