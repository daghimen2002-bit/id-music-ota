import React, { useEffect, useState } from 'react';
import { Image, Platform, StyleSheet, Text, View } from 'react-native';
import { isCleanArtworkURL } from '../types';
import { useAppTheme } from '../theme/ThemeContext';
import {
  getCachedArtworkUri,
  invalidateCachedArtwork,
  queueArtworkCache,
  subscribeArtworkCached,
} from '../services/artworkCache';

interface Props {
  uri?: string;
  size?: number;
  width?: number;
  height?: number;
  radius?: number;
  accent?: string;
  iconSize?: number;
}

export const Artwork: React.FC<Props> = React.memo(({
  uri,
  size = 50,
  width,
  height,
  radius = 10,
  accent = '#FA2D48',
  iconSize = 22,
}) => {
  const { colors } = useAppTheme();
  const [failed, setFailed] = useState(false);
  const [localUri, setLocalUri] = useState<string | undefined>(() => getCachedArtworkUri(uri));

  useEffect(() => {
    setFailed(false);
    const resolved = getCachedArtworkUri(uri);
    setLocalUri(resolved);
    if (!uri || !isCleanArtworkURL(uri)) return;
    if (!resolved?.startsWith('file://')) {
      queueArtworkCache(uri);
      return subscribeArtworkCached(uri, (cachedPath) => {
        setFailed(false);
        setLocalUri(cachedPath);
      });
    }
  }, [uri]);

  const w = width ?? size;
  const h = height ?? size;
  const activeUri = localUri || uri;
  const isLocalFile = Boolean(activeUri?.startsWith('file://'));
  const valid = !failed && isCleanArtworkURL(activeUri);

  return (
    <View
      style={[
        styles.box,
        { width: w, height: h, borderRadius: radius, backgroundColor: colors.card },
      ]}>
      {valid ? (
        <Image
          source={
            Platform.OS === 'ios' && !isLocalFile
              ? { uri: activeUri, cache: 'force-cache' as const }
              : { uri: activeUri }
          }
          style={{ width: w, height: h }}
          resizeMode="cover"
          fadeDuration={isLocalFile ? 0 : 120}
          onError={() => {
            if (isLocalFile && uri && activeUri !== uri) {
              invalidateCachedArtwork(uri);
              setLocalUri(uri);
            } else {
              setFailed(true);
            }
          }}
        />
      ) : (
        <View style={[styles.fallback, { backgroundColor: accent + '26' }]}>
          <Text style={{ fontSize: iconSize, color: accent }}>♫</Text>
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  box: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
