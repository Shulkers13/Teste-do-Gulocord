export const SCREEN_RESOLUTIONS = [
  { value: 480, width: 854, label: "480p", bitrate: 1_000_000 },
  { value: 720, width: 1280, label: "720p (HD)", bitrate: 2_200_000 },
  { value: 1080, width: 1920, label: "1080p (Full HD)", bitrate: 4_000_000 },
  { value: 1440, width: 2560, label: "1440p (QHD)", bitrate: 6_500_000 },
] as const;

export const SCREEN_FRAME_RATES = [15, 30, 60] as const;

export interface ScreenSharePreferences {
  screenResolution: (typeof SCREEN_RESOLUTIONS)[number]["value"];
  screenFps: (typeof SCREEN_FRAME_RATES)[number];
}

export const DEFAULT_SCREEN_SHARE: ScreenSharePreferences = {
  screenResolution: 720,
  screenFps: 30,
};

export function screenShareProfile(prefs: ScreenSharePreferences) {
  const resolution = SCREEN_RESOLUTIONS.find(({ value }) => value === prefs.screenResolution)
    ?? SCREEN_RESOLUTIONS[1];
  const fps = SCREEN_FRAME_RATES.find((value) => value === prefs.screenFps) ?? DEFAULT_SCREEN_SHARE.screenFps;
  return {
    width: resolution.width,
    height: resolution.value,
    fps,
    maxBitrate: Math.round(resolution.bitrate * (fps === 60 ? 1.5 : fps === 15 ? 0.7 : 1)),
  };
}

export function screenCaptureConstraints({ width, height, fps }: ReturnType<typeof screenShareProfile>): MediaTrackConstraints {
  // getDisplayMedia accepts limits, but not min/exact constraints.
  return {
    width: { ideal: width, max: width },
    height: { ideal: height, max: height },
    frameRate: { ideal: fps, max: fps },
  };
}