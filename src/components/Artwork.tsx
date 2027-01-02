import React, { useEffect, useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import FastImage from 'react-native-fast-image';
import { isCleanArtworkURL } from '../types';
import { getArtworkFallbackChain, upgradeArtworkUrl } from '../utils/artworkUrl';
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
  highRes?: boolean;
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
  highRes = false,
}) => {
  const { colors, isDark } = useAppTheme();
  const [failed, setFailed] = useState(false);
  const [fallbackIdx, setFallbackIdx] = useState(0);
  const [sandboxTick, setSandboxTick] = useState(0);
  const w = width ?? size;
  const h = height ?? size;
  const targetSize = highRes || w >= 180 || h >= 180 ? 1200 : 400;
  const [localUri, setLocalUri] = useState<string | undefined>(() =>
    getCachedArtworkUri(upgradeArtworkUrl(uri, targetSize)),
  );

  useEffect(() => {
    return subscribeSandboxDirs(() => {
      setFailed(false);
      setFallbackIdx(0);
      setSandboxTick((t) => t + 1);
    });
  }, []);

  useEffect(() => {
    setFailed(false);
    setFallbackIdx(0);
    const healedInput = resolveLocalSandboxUri(uri);
    const upgradedInput = upgradeArtworkUrl(healedInput, targetSize);
    if ((highRes || targetSize >= 1200) && upgradedInput && /^https?:\/\//i.test(upgradedInput)) {
      setLocalUri(undefined);
      return;
    }
    const resolved = getCachedArtworkUri(upgradedInput);
    setLocalUri(resolved);
    if (!upgradedInput || !isCleanArtworkURL(upgradedInput)) return;
    if (!resolved?.startsWith('file://')) {
      cacheArtworkNatively(upgradedInput).then((cached) => {
        if (cached?.startsWith('file://')) {
          setFailed(false);
          setLocalUri(resolveLocalSandboxUri(cached));
        } else {
          queueArtworkCache(upgradedInput);
        }
      });
      return subscribeArtworkCached(upgradedInput, (cachedPath) => {
        setFailed(false);
        setLocalUri(resolveLocalSandboxUri(cachedPath));
      });
    }
  }, [uri, sandboxTick, targetSize, highRes]);

  const healedUri = resolveLocalSandboxUri(uri);
  const remoteCandidates = React.useMemo(
    () => getArtworkFallbackChain(healedUri, targetSize),
    [healedUri, targetSize],
  );
  const currentRemoteCandidate = remoteCandidates[fallbackIdx] || healedUri;
  const resolvedLocal = resolveLocalSandboxUri(localUri);
  const activeUri =
    resolvedLocal?.startsWith('file://')
      ? resolvedLocal
      : currentRemoteCandidate;
  const resolvedVideoUri = resolveLocalSandboxUri(videoUri);
  const isLocalFile = Boolean(activeUri?.startsWith('file://'));
  const valid = !failed && isCleanArtworkURL(activeUri);
  const showVideoFrame = Boolean(resolvedVideoUri && IDVideoCoverNativeView && !isLocalFile);
  const VideoThumb: any = IDVideoCoverNativeView;

  const handleRemoteError = () => {
    if (fallbackIdx + 1 < remoteCandidates.length) {
      setFallbackIdx((i) => i + 1);
    } else {
      setFailed(true);
    }
  };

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
              if (healedUri && activeUri !== healedUri) {
                invalidateCachedArtwork(upgradeArtworkUrl(healedUri, targetSize));
                setLocalUri(healedUri);
              } else if (remoteCandidates.length > 0) {
                setLocalUri(undefined);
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
            onError={handleRemoteError}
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
            onError={handleRemoteError}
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
