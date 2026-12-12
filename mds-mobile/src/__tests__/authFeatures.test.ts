import {
  getAuthFeatureNotices,
  resolveMobileAuthFeatureConfig,
} from '../config/authFeatures';

describe('mobile auth feature flags', () => {
  it('defaults Google OAuth to disabled', () => {
    const config = resolveMobileAuthFeatureConfig({}, 'android');

    expect(config.googleOAuthEnabled).toBe(false);
    expect(config.googleOAuthConfigured).toBe(false);
    expect(config.googleOAuthAvailable).toBe(false);
    expect(config.googleOAuthStatusMessage).toBeNull();
  });

  it('only enables Google OAuth when both the flag and client ID are present', () => {
    const config = resolveMobileAuthFeatureConfig(
      {
        EXPO_PUBLIC_ENABLE_GOOGLE_OAUTH: 'true',
        EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID: 'android-client-id',
      },
      'android'
    );

    expect(config.googleOAuthEnabled).toBe(true);
    expect(config.googleOAuthConfigured).toBe(true);
    expect(config.googleOAuthAvailable).toBe(true);
    expect(config.googleOAuthClientId).toBe('android-client-id');
    expect(config.googleOAuthStatusMessage).toBeNull();
  });

  it('does not return UI notices for disabled features', () => {
    const config = resolveMobileAuthFeatureConfig({}, 'android');

    expect(
      getAuthFeatureNotices(
        {
          includeGoogleOAuth: true,
        },
        config
      )
    ).toEqual([]);
  });

  it('does not return UI notices for enabled but unconfigured features', () => {
    const config = resolveMobileAuthFeatureConfig(
      {
        EXPO_PUBLIC_ENABLE_GOOGLE_OAUTH: 'true',
      },
      'android'
    );

    expect(
      getAuthFeatureNotices(
        {
          includeGoogleOAuth: true,
        },
        config
      )
    ).toEqual([]);
  });
});
