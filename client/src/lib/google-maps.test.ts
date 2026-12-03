import { describe, expect, it } from "vitest";
import { buildGoogleMapsDirectionsUrl, buildGoogleMapsNativeUri, isMobilePlatform } from "./google-maps";

describe("Google Maps navigation links", () => {
  const destination = { lat: 23.757612, lng: 90.389915 };
  const origin = { lat: 23.810332, lng: 90.412519 };

  it("builds a cross-platform HTTPS directions URL with destination and optional origin", () => {
    const withoutOrigin = new URL(buildGoogleMapsDirectionsUrl({ destination }));
    expect(withoutOrigin.origin + withoutOrigin.pathname).toBe("https://www.google.com/maps/dir/");
    expect(withoutOrigin.searchParams.get("api")).toBe("1");
    expect(withoutOrigin.searchParams.get("destination")).toBe("23.757612,90.389915");
    expect(withoutOrigin.searchParams.get("travelmode")).toBe("driving");
    expect(withoutOrigin.searchParams.has("origin")).toBe(false);

    const withOrigin = new URL(buildGoogleMapsDirectionsUrl({ origin, destination }));
    expect(withOrigin.searchParams.get("origin")).toBe("23.810332,90.412519");
    expect(withOrigin.searchParams.get("destination")).toBe("23.757612,90.389915");
  });

  it("detects mobile platforms accurately", () => {
    expect(isMobilePlatform("Mozilla/5.0 (Linux; Android 14; Pixel 8)")).toBe("android");
    expect(isMobilePlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe("ios");
    expect(isMobilePlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("desktop");
  });

  it("formats Android, iOS, and desktop URIs properly", () => {
    expect(buildGoogleMapsNativeUri({ origin, destination, platform: "android" })).toBe("google.navigation:q=23.757612,90.389915&mode=d");
    expect(buildGoogleMapsNativeUri({ origin, destination, platform: "ios" })).toBe(
      "comgooglemaps://?saddr=23.810332,90.412519&daddr=23.757612,90.389915&directionsmode=driving",
    );
    expect(buildGoogleMapsNativeUri({ origin, destination, platform: "desktop" })).toContain("https://www.google.com/maps/dir/?");
  });
});
