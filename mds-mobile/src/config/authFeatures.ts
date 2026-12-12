import { Platform } from 'react-native';

type EnvSource = Record<string, string | undefined>;

const TRUE_VALUES = new Set(['1', 'true', 'yes', 'on']);
const FALSE_VALUES = new Set(['0', 'false', 'no', 'off']);

export interface MobileAuthFeatureConfig {
  googleOAuthEnabled: boolean;
  googleOAuthConfigured: boolean;
  googleOAuthAvailable: boolean;
  googleOAuthClientId: string;
  googleOAuthStatusMessage: string | null;
}

export function parseBooleanEnv(value: string | undefined, defaultValue = false): boolean {
  const normalized = String(value ?? '').trim().toLowerCase();

  if (!normalized) {
    return defaultValue;
  }

  if (TRUE_VALUES.has(normalized)) {
    return true;
  }

  if (FALSE_VALUES.has(normalized)) {
    return false;
  }

  return defaultValue;
}

function resolveGoogleClientId(env: EnvSource, platform: string): string {
  const genericClientId = String(env.EXPO_PUBLIC_GOOGLE_CLIENT_ID ?? '').trim();

  if (platform === 'ios') {
    return String(env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? genericClientId).trim();
  }

  if (platform === 'android') {
    return String(env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? genericClientId).trim();
  }

  return genericClientId;
}

export function resolveMobileAuthFeatureConfig(
  env: EnvSource = process.env as EnvSource,
  platform: string = Platform.OS
): MobileAuthFeatureConfig {
  const googleOAuthEnabled = parseBooleanEnv(env.EXPO_PUBLIC_ENABLE_GOOGLE_OAUTH, false);
  const googleOAuthClientId = resolveGoogleClientId(env, platform);
  const googleOAuthConfigured = googleOAuthClientId.length > 0;
  const googleOAuthAvailable = googleOAuthEnabled && googleOAuthConfigured;

  return {
    googleOAuthEnabled,
    googleOAuthConfigured,
    googleOAuthAvailable,
    googleOAuthClientId,
    googleOAuthStatusMessage: null,
  };
}

export const mobileAuthFeatureConfig = resolveMobileAuthFeatureConfig();

export function getAuthFeatureNotices(
  {
    includeGoogleOAuth = false,
  }: {
    includeGoogleOAuth?: boolean;
  },
  config: MobileAuthFeatureConfig = mobileAuthFeatureConfig
): string[] {
  const notices: string[] = [];

  if (includeGoogleOAuth && config.googleOAuthStatusMessage) {
    notices.push(config.googleOAuthStatusMessage);
  }

  return notices;
}
