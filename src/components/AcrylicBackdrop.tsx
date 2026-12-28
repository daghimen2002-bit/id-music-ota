import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { ThemeStyle } from '../types';
import { useAppTheme } from '../theme/ThemeContext';

interface Props {
  themeStyle?: ThemeStyle;
  accent?: string;
}

/**
 * Pure spotless solid background (#FFFFFF in Light Mode, #000000 in Dark Mode).
 * All decorative circles, radial gradients, and ambient blobs are removed.
 */
export const AcrylicBackdrop: React.FC<Props> = React.memo(() => {
  const { colors } = useAppTheme();
  return <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { backgroundColor: colors.bg }]} />;
});
