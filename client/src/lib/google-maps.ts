import type { LatLng } from "./map-config";

// Google Maps directions helper for active rides (Requirement 10 & 12):
// - Uses Google's official cross-platform Directions URL (`dir/?api=1`) which invokes
//   the native Google Maps app on Android (App Links) and iOS (Universal Links) when
//   installed, and falls back seamlessly to browser Google Maps when not installed.
// - Never forces native custom URL schemes that show broken alert dialogs on iOS Safari
//   when the app is absent. Always keeps UniGo open independently in its own tab/window.

export function buildGoogleMapsDirectionsUrl({
  origin,
  destination,
}: {
  origin?: LatLng | null;
  destination: LatLng;
}): string {
  const params = new URLSearchParams({
    api: "1",
    destination: `${destination.lat.toFixed(6)},${destination.lng.toFixed(6)}`,
    travelmode: "driving",
  });
  if (origin && Number.isFinite(origin.lat) && Number.isFinite(origin.lng)) {
    params.set("origin", `${origin.lat.toFixed(6)},${origin.lng.toFixed(6)}`);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function isMobilePlatform(userAgent = typeof navigator !== "undefined" ? navigator.userAgent : ""): "android" | "ios" | "desktop" {
  if (/Android/i.test(userAgent)) return "android";
  if (/iPad|iPhone|iPod/i.test(userAgent)) return "ios";
  return "desktop";
}

// Optional native deep-link URI when explicitly invoked from Android/iOS bridges;
// browser UI uses buildGoogleMapsDirectionsUrl so fallback is guaranteed.
export function buildGoogleMapsNativeUri({
  origin,
  destination,
  platform = isMobilePlatform(),
}: {
  origin?: LatLng | null;
  destination: LatLng;
  platform?: "android" | "ios" | "desktop";
}): string {
  const dest = `${destination.lat.toFixed(6)},${destination.lng.toFixed(6)}`;
  if (platform === "android") {
    return `google.navigation:q=${dest}&mode=d`;
  }
  if (platform === "ios") {
    const originParam = origin && Number.isFinite(origin.lat) && Number.isFinite(origin.lng) ? `saddr=${origin.lat.toFixed(6)},${origin.lng.toFixed(6)}&` : "";
    return `comgooglemaps://?${originParam}daddr=${dest}&directionsmode=driving`;
  }
  return buildGoogleMapsDirectionsUrl({ origin, destination });
}
