import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { isCleanArtworkURL } from '../types';
import { useAppTheme } from '../theme/ThemeContext';

interface Props {
  uri?: string;
  size?: number;
  width?: number;
  height?: number;
  radius?: number;
  accent?: string;
  iconSize?: number;
}

export const Artwork: React.FC<Props> = ({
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
  const w = width ?? size;
  const h = height ?? size;
  const valid = !failed && isCleanArtworkURL(uri);

  return (
    <View
      style={[
        styles.box,
        { width: w, height: h, borderRadius: radius, backgroundColor: colors.card },
      ]}>
      {valid ? (
        <Image
          source={{ uri }}
          style={{ width: w, height: h }}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <View style={[styles.fallback, { backgroundColor: accent + '26' }]}>
          <Text style={{ fontSize: iconSize, color: accent }}>♫</Text>
        </View>
      )}
    </View>
  );
};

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
