import { useCallback, useEffect, useRef, useState } from "react";
import { metresBetween, type LatLng } from "../../lib/map-config";
import { chatSocket, type AckError } from "../../lib/socket";

// Live location during an active ride (Requirement 11 & 12):
// - Only the Rider shares GPS coordinates while status === IN_PROGRESS.
// - Adaptive throttling reduces battery and data consumption (5s while moving
//   >= 10m; 15s stationary heartbeat).
// - Handles permission denial, weak GPS signals (accuracy > 150m), and transient
//   network disconnections gracefully, and clears watches immediately on
//   completion, cancellation, or unmount.

export type LivePosition = LatLng & { at: number; accuracy?: number; heading?: number | null };

const MOVE_SEND_MS = 5000;
const HEARTBEAT_MS = 15_000;
const MIN_MOVE_METRES = 10;
const WEAK_ACCURACY_METRES = 150;
// A position older than this is shown as "last seen"
export const STALE_AFTER_MS = 60_000;

type Update = { activityId: string; userId: string; lat: number; lng: number; accuracy?: number; heading?: number | null; at: string };

export function useLiveLocation(activityId: string, canListen: boolean, canShare = false) {
  const [sharing, setSharing] = useState(false);
  const [paused, setPaused] = useState(false);
  const [mine, setMine] = useState<LivePosition | null>(null);
  const [peer, setPeer] = useState<LivePosition | null>(null);
  const [signalWeak, setSignalWeak] = useState(false);
  const [networkIssue, setNetworkIssue] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const watchId = useRef<number | null>(null);
  const lastSent = useRef<{ at: number; point: LatLng } | null>(null);

  // Subscribe to authorized Rider location updates only while the ride is active (IN_PROGRESS)
  useEffect(() => {
    if (!canListen || !activityId) {
      setPeer(null);
      return;
    }
    const offUpdate = chatSocket.on("location:update", ((update: Update) => {
      if (update.activityId !== activityId) return;
      setPeer({ lat: update.lat, lng: update.lng, accuracy: update.accuracy, heading: update.heading, at: Date.parse(update.at) || Date.now() });
    }) as never);
    const offStop = chatSocket.on("location:stopped", ((event: { activityId: string }) => {
      if (event.activityId === activityId) setPeer(null);
    }) as never);
    return () => {
      offUpdate();
      offStop();
    };
  }, [activityId, canListen]);

  const stopWatchOnly = useCallback(() => {
    if (watchId.current !== null) navigator.geolocation?.clearWatch(watchId.current);
    watchId.current = null;
    lastSent.current = null;
    setSharing(false);
    setMine(null);
    setSignalWeak(false);
    setNetworkIssue(false);
  }, []);

  const stop = useCallback(() => {
    setPaused(true);
    stopWatchOnly();
    if (activityId) chatSocket.emit("location:stop", { activityId });
  }, [activityId, stopWatchOnly]);

  const beginWatch = useCallback(() => {
    if (watchId.current !== null || !canShare || !activityId) return;
    if (!("geolocation" in navigator)) {
      setError("UNSUPPORTED");
      return;
    }
    setError(null);
    setSharing(true);
    watchId.current = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const now = Date.now();
        const accuracy = Number.isFinite(coords.accuracy) ? Math.min(100_000, Math.round(coords.accuracy)) : undefined;
        setSignalWeak(accuracy !== undefined && accuracy > WEAK_ACCURACY_METRES);

        const position: LivePosition = {
          lat: coords.latitude,
          lng: coords.longitude,
          accuracy,
          heading: coords.heading,
          at: now,
        };
        setMine(position);

        const prev = lastSent.current;
        const elapsed = prev ? now - prev.at : Number.POSITIVE_INFINITY;
        const moved = prev ? metresBetween(prev.point, position) : Number.POSITIVE_INFINITY;
        const shouldSend = !prev || (moved >= MIN_MOVE_METRES && elapsed >= MOVE_SEND_MS) || elapsed >= HEARTBEAT_MS;
        if (!shouldSend) return;

        lastSent.current = { at: now, point: { lat: position.lat, lng: position.lng } };
        chatSocket
          .emitWithAck<{ ok: true }>("location:share", {
            activityId,
            lat: position.lat,
            lng: position.lng,
            accuracy,
            heading: coords.heading !== null && Number.isFinite(coords.heading) ? coords.heading : null,
            speed: coords.speed !== null && Number.isFinite(coords.speed) ? Math.min(200, coords.speed) : null,
          })
          .then((response) => {
            const failure = (response as AckError).error;
            if (failure) {
              setError(failure.code);
              stopWatchOnly();
              chatSocket.emit("location:stop", { activityId });
            } else {
              setNetworkIssue(false);
            }
          })
          .catch(() => {
            // Transient disconnect or background suspend: keep watch alive for the next fix
            setNetworkIssue(true);
          });
      },
      (failure) => {
        if (failure.code === failure.PERMISSION_DENIED) {
          setError("PERMISSION_DENIED");
          setPaused(true);
          stopWatchOnly();
          chatSocket.emit("location:stop", { activityId });
        } else {
          // Weak GPS signal or timeout: surface warning without tearing down the active watch
          setSignalWeak(true);
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15_000 },
    );
  }, [activityId, canShare, stopWatchOnly]);

  const start = useCallback(() => {
    setPaused(false);
    beginWatch();
  }, [beginWatch]);

  // Automatically start Rider GPS sharing when entering IN_PROGRESS unless paused or failed permission
  useEffect(() => {
    if (canShare && !paused && error !== "PERMISSION_DENIED" && error !== "UNSUPPORTED") {
      beginWatch();
    } else if (!canShare && watchId.current !== null) {
      stopWatchOnly();
      if (activityId) chatSocket.emit("location:stop", { activityId });
    }
  }, [canShare, paused, error, beginWatch, stopWatchOnly, activityId]);

  // Reset throttle when Rider returns from Google Maps / background tab so passenger gets immediate fix
  useEffect(() => {
    if (!canShare) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        lastSent.current = null;
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [canShare]);

  // Stop sharing cleanly on unmount
  useEffect(() => () => {
    if (watchId.current !== null) {
      navigator.geolocation?.clearWatch(watchId.current);
      watchId.current = null;
      if (activityId) chatSocket.emit("location:stop", { activityId });
    }
  }, [activityId]);

  return { sharing, mine, peer, signalWeak, networkIssue, error, start, stop };
}
