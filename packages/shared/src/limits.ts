export const ROOM_LIMITS = {
  MAX_PARTICIPANTS: 15,
  MAX_PDF_SLOTS: 3,
  MAX_IMAGE_SLOTS: 5,
  MAX_VIDEO_SLOTS: 1,
  MAX_OTHER_SLOTS: 10,
  MAX_PANELS: 4,
  MAX_PDF_BYTES: 20 * 1024 * 1024, // 20 MB
  MAX_IMAGE_BYTES: 5 * 1024 * 1024, // 5 MB
  MAX_VIDEO_BYTES: 50 * 1024 * 1024, // 50 MB
  MAX_OTHER_BYTES: 25 * 1024 * 1024, // 25 MB
  MAX_RECORDING_MINUTES: 60,
  SCREEN_RECORDING_BPS: 450_000, // 450 kbps keeps text crisp & stretches 10GB R2 to ~50+ hrs
  MAX_GLOBAL_R2_BYTES: 9 * 1024 * 1024 * 1024, // 9.0 GB hard cap under 10 GB R2 free tier
  RETENTION_DAYS: 3, // 72-hour auto-expiry to protect ₹0 budget
  PASSCODE_LENGTH: 6,
  CURSOR_THROTTLE_MS: 50, // 20 Hz with client-side exponential rAF smoothing for silky 60-120fps cursors
} as const;

export const PASSCODE_CHARSET = {
  UPPER: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
  LOWER: 'abcdefghijkmnopqrstuvwxyz',
  DIGITS: '23456789',
  SYMBOLS: '!@#$%&*?',
} as const;
