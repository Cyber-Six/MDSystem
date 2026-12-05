import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ImageProps,
  StyleProp,
  StyleSheet,
  View,
  ImageStyle,
} from 'react-native';
import { axiosRequest, getApiBaseUrl, TokenStorage } from '../../core';
import { useTheme, colors } from '../../context/ThemeContext';

interface SecureAnnouncementImageProps {
  pubmat: string;
  style?: StyleProp<ImageStyle>;
  resizeMode?: ImageProps['resizeMode'];
}

type ImageSource = { uri: string; headers?: { Authorization: string } };
const MAX_CACHED_IMAGE_CHARS = 16 * 1024 * 1024;
const cachedImages = new Map<string, ImageSource>();
const pendingImages = new Map<string, Promise<ImageSource>>();
let cachedImageChars = 0;

function removeCachedImage(pubmat: string) {
  const source = cachedImages.get(pubmat);
  if (source) cachedImageChars -= source.uri.length;
  cachedImages.delete(pubmat);
}

const getMimeTypeFromHeaders = (headers: unknown): string => {
  if (!headers || typeof headers !== 'object') return 'image/jpeg';

  const map = headers as Record<string, unknown>;
  const headerValue = map['content-type'] ?? map['Content-Type'];

  if (Array.isArray(headerValue)) {
    return typeof headerValue[0] === 'string' ? headerValue[0] : 'image/jpeg';
  }

  if (typeof headerValue === 'string' && headerValue.length > 0) {
    return headerValue.split(';')[0].trim() || 'image/jpeg';
  }

  return 'image/jpeg';
};

const payloadToBase64 = (payload: unknown): string => {
  if (typeof payload === 'string') {
    try {
      return btoa(payload);
    } catch {
      return payload;
    }
  }

  let bytes: Uint8Array | null = null;
  if (payload instanceof ArrayBuffer) {
    bytes = new Uint8Array(payload);
  } else if (ArrayBuffer.isView(payload)) {
    bytes = new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
  }

  if (!bytes) {
    throw new Error('Unsupported image payload');
  }

  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }

  return btoa(binary);
};

async function getRemoteSource(pubmat: string): Promise<ImageSource> {
  const uri = `${getApiBaseUrl()}/media/record/announcement/${pubmat}`;
  const token = await TokenStorage.getAccessToken();
  return token ? { uri, headers: { Authorization: `Bearer ${token}` } } : { uri };
}

function loadImage(pubmat: string): Promise<ImageSource> {
  const cached = cachedImages.get(pubmat);
  if (cached) {
    cachedImages.delete(pubmat);
    cachedImages.set(pubmat, cached);
    return Promise.resolve(cached);
  }

  const pending = pendingImages.get(pubmat);
  if (pending) return pending;

  const request = axiosRequest.get(`/media/record/announcement/${pubmat}`, { responseType: 'arraybuffer' })
    .then(({ data, headers }) => {
      let source: ImageSource;
      try {
        source = { uri: `data:${getMimeTypeFromHeaders(headers)};base64,${payloadToBase64(data)}` };
      } catch {
        return getRemoteSource(pubmat);
      }
      if (source.uri.length <= MAX_CACHED_IMAGE_CHARS) {
        for (const key of cachedImages.keys()) {
          if (cachedImageChars + source.uri.length <= MAX_CACHED_IMAGE_CHARS) break;
          removeCachedImage(key);
        }
        cachedImages.set(pubmat, source);
        cachedImageChars += source.uri.length;
      }
      return source;
    }).finally(() => pendingImages.delete(pubmat));
  pendingImages.set(pubmat, request);
  return request;
}

export const SecureAnnouncementImage: React.FC<SecureAnnouncementImageProps> = ({
  pubmat,
  style,
  resizeMode = 'cover',
}) => {
  const { isDark } = useTheme();
  const [image, setImage] = useState<{ pubmat: string; source: ImageSource | null } | null>(null);
  const current = image?.pubmat === pubmat ? image : null;
  const source = current?.source;

  useEffect(() => {
    let cancelled = false;

    loadImage(pubmat).then(source => {
      if (!cancelled) setImage({ pubmat, source });
    }).catch(() => {
      if (!cancelled) setImage({ pubmat, source: null });
    });

    return () => {
      cancelled = true;
    };
  }, [pubmat]);

  if (!current) {
    return (
      <View
        style={[
          style,
          styles.placeholder,
          { backgroundColor: isDark ? colors.neutral[700] : colors.neutral[100] },
        ]}
      >
        <ActivityIndicator size="small" color={colors.primary[500]} />
      </View>
    );
  }

  if (!source) {
    return (
      <View
        style={[
          style,
          styles.placeholder,
          { backgroundColor: isDark ? colors.neutral[700] : colors.neutral[100] },
        ]}
      />
    );
  }

  return (
    <Image
      source={source}
      style={style}
      resizeMode={resizeMode}
      onError={async () => {
        if (cachedImages.get(pubmat) === source) removeCachedImage(pubmat);
        const fallback = source.uri.startsWith('data:') ? await getRemoteSource(pubmat).catch(() => null) : null;
        setImage(previous => previous === current ? { pubmat, source: fallback } : previous);
      }}
    />
  );
};

const styles = StyleSheet.create({
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default SecureAnnouncementImage;
