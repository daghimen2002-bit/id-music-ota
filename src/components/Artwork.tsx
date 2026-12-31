import React, { useEffect, useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import FastImage from 'react-native-fast-image';
import { isCleanArtworkURL } from '../types';
import { useAppTheme } from '../theme/ThemeContext';
import { MusicNoteSvgIcon } from './SettingsIcons';
import {
  cacheArtworkNatively,
  getCachedArtworkUri,
  invalidateCachedArtwork,
  queueArtworkCache,
  resolveLocalSandboxUri,
  subscribeArtworkCached,
  subscribeSandboxDirs,
} from '../services/artworkCache';
import { IDVideoCoverNativeView } from '../services/nativeV3';

interface Props {
  uri?: string;
  videoUri?: string;
  size?: number;
  width?: number;
  height?: number;
  radius?: number;
  accent?: string;
  iconSize?: number;
}

export const Artwork: React.FC<Props> = React.memo(({
  uri,
  videoUri,
  size = 50,
  width,
  height,
  radius = 10,
  accent: _accent = '#FA2D48',
  iconSize = 22,
}) => {
  const { colors, isDark } = useAppTheme();
  const [failed, setFailed] = useState(false);
  const [sandboxTick, setSandboxTick] = useState(0);
  const [localUri, setLocalUri] = useState<string | undefined>(() => getCachedArtworkUri(uri));

  useEffect(() => {
    return subscribeSandboxDirs(() => {
      setFailed(false);
      setSandboxTick((t) => t + 1);
    });
  }, []);

  useEffect(() => {
    setFailed(false);
    const healedInput = resolveLocalSandboxUri(uri);
    const resolved = getCachedArtworkUri(healedInput);
    setLocalUri(resolved);
    if (!healedInput || !isCleanArtworkURL(healedInput)) return;
    if (!resolved?.startsWith('file://')) {
      cacheArtworkNatively(healedInput).then((cached) => {
        if (cached?.startsWith('file://')) {
          setFailed(false);
          setLocalUri(resolveLocalSandboxUri(cached));
        } else {
          queueArtworkCache(healedInput);
        }
      });
      return subscribeArtworkCached(healedInput, (cachedPath) => {
        setFailed(false);
        setLocalUri(resolveLocalSandboxUri(cachedPath));
      });
    }
  }, [uri, sandboxTick]);

  const w = width ?? size;
  const h = height ?? size;
  const healedUri = resolveLocalSandboxUri(uri);
  const activeUri = resolveLocalSandboxUri(localUri) || healedUri;
  const resolvedVideoUri = resolveLocalSandboxUri(videoUri);
  const isLocalFile = Boolean(activeUri?.startsWith('file://'));
  const valid = !failed && isCleanArtworkURL(activeUri);
  const showVideoFrame = Boolean(resolvedVideoUri && IDVideoCoverNativeView && !isLocalFile);
  const VideoThumb: any = IDVideoCoverNativeView;

  return (
    <View
      style={[
        styles.box,
        { width: w, height: h, borderRadius: radius, backgroundColor: colors.card },
      ]}>
      {showVideoFrame && resolvedVideoUri ? (
        <VideoThumb
          source={{ uri: resolvedVideoUri }}
          paused={true}
          muted={true}
          loop={false}
          resizeMode="cover"
          style={{ width: w, height: h }}
        />
      ) : valid && activeUri ? (
        isLocalFile ? (
          <Image
            source={{ uri: activeUri }}
            style={{ width: w, height: h }}
            resizeMode="cover"
            fadeDuration={0}
            onError={() => {
              if (uri && activeUri !== uri) {
                invalidateCachedArtwork(uri);
                setLocalUri(uri);
              } else {
                setFailed(true);
              }
            }}
          />
        ) : FastImage ? (
          <FastImage
            source={{
              uri: activeUri,
              cache: FastImage.cacheControl?.immutable,
              priority: FastImage.priority?.high,
            }}
            style={{ width: w, height: h }}
            resizeMode={FastImage.resizeMode?.cover || 'cover'}
            onError={() => {
              setFailed(true);
            }}
          />
        ) : (
          <Image
            source={
              Platform.OS === 'ios'
                ? { uri: activeUri, cache: 'force-cache' as const }
                : { uri: activeUri }
            }
            style={{ width: w, height: h }}
            resizeMode="cover"
            fadeDuration={0}
            onError={() => {
              setFailed(true);
            }}
          />
        )
      ) : (
        <View style={[styles.fallback, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(60,60,67,0.08)' }]}>
          <MusicNoteSvgIcon size={iconSize} color={colors.textMuted} />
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
