import type { BrowserContext } from '@playwright/test';

/**
 * The app gates every page behind a geolocation check and, when it fails, shows
 * a blocking "Enable location access" dialog whose backdrop swallows clicks.
 * Playwright's context geolocation alone was not enough - getCurrentPosition
 * still timed out - so resolve the browser API directly.
 *
 * Apply to the context before any page is created.
 */
export const TORONTO = { latitude: 43.6532, longitude: -79.3832 } as const;

export async function stubGeolocation(
  context: BrowserContext,
  { latitude, longitude }: { latitude: number; longitude: number } = TORONTO,
): Promise<void> {
  await context.addInitScript(
    ([lat, lng]: [number, number]) => {
      const position: GeolocationPosition = {
        coords: {
          latitude: lat,
          longitude: lng,
          accuracy: 20,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON() {
            return this;
          },
        },
        timestamp: Date.now(),
        toJSON() {
          return this;
        },
      };
      navigator.geolocation.getCurrentPosition = (onSuccess) => onSuccess(position);
      navigator.geolocation.watchPosition = (onSuccess) => {
        onSuccess(position);
        return 1;
      };
    },
    [latitude, longitude] as [number, number],
  );
}
