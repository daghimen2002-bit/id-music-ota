import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, useColorScheme } from 'react-native';
import { NativeStorage } from '../services/native';
import { FastKV } from '../services/nativeV3';

export type ColorMode = 'light' | 'dark';

export const APPLE_MUSIC_ACCENT_LIGHT = '#FA2D48';
export const APPLE_MUSIC_ACCENT_DARK = '#FF375F';

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 250, g: 45, b: 72 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

export function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function getContrastTextColor(bgHex: string): '#000000' | '#FFFFFF' {
  return getRelativeLuminance(bgHex) > 0.42 ? '#000000' : '#FFFFFF';
}

export interface ThemeColors {
  bg: string;
  card: string;
  cardAlt: string;
  border: string;
  borderStrong: string;
  borderAccent: string;
  accentTint: string;
  accentContrast: '#000000' | '#FFFFFF';
  accentBtnBorder: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  tabBar: string;
  tabBarBorder: string;
  tabActivePill: string;
  tabIconActive: string;
  tabIconInactive: string;
  miniBg: string;
  miniBorder: string;
  modalBg: string;
  sheetBg: string;
  chipBg: string;
  inputBg: string;
  placeholder: string;
  statusBar: 'dark-content' | 'light-content';
}

export function buildThemeColors(isDark: boolean, accentOverride?: string): ThemeColors {
  const accentColor = accentOverride || (isDark ? APPLE_MUSIC_ACCENT_DARK : APPLE_MUSIC_ACCENT_LIGHT);
  const accentContrast = getContrastTextColor(accentColor);
  const lum = getRelativeLuminance(accentColor);
  const needsBtnBorder = (!isDark && lum > 0.78) || (isDark && lum < 0.08);

  if (!isDark) {
    const safeTabActive = lum > 0.78 ? '#111111' : accentColor;
    return {
      bg: '#FFFFFF',
      card: '#F2F2F7',
      cardAlt: '#F7F7F7',
      border: 'rgba(0,0,0,0.09)',
      borderStrong: 'rgba(0,0,0,0.16)',
      borderAccent: lum > 0.82 ? 'rgba(0,0,0,0.16)' : hexToRgba(accentColor, 0.22),
      accentTint: hexToRgba(accentColor, 0.06),
      accentContrast,
      accentBtnBorder: needsBtnBorder ? 'rgba(0,0,0,0.22)' : 'transparent',
      text: '#000000',
      textSecondary: '#1F2937',
      textMuted: 'rgba(60,60,67,0.62)',
      tabBar: 'rgba(255, 255, 255, 0.52)',
      tabBarBorder: lum > 0.82 ? 'rgba(0,0,0,0.09)' : hexToRgba(accentColor, 0.16),
      tabActivePill: lum > 0.82 ? 'rgba(0,0,0,0.07)' : hexToRgba(accentColor, 0.12),
      tabIconActive: safeTabActive,
      tabIconInactive: 'rgba(0, 0, 0, 0.72)',
      miniBg: 'rgba(255, 255, 255, 0.52)',
      miniBorder: lum > 0.82 ? 'rgba(0,0,0,0.09)' : hexToRgba(accentColor, 0.16),
      modalBg: '#FFFFFF',
      sheetBg: '#F7F7F9',
      chipBg: '#EAEAEF',
      inputBg: '#F2F2F7',
      placeholder: '#4B5563',
      statusBar: 'dark-content',
    };
  }

  const safeTabActive = lum < 0.08 ? '#FFFFFF' : accentColor;
  return {
    bg: '#000000',
    card: '#141414',
    cardAlt: '#1C1C1E',
    border: 'rgba(255,255,255,0.11)',
    borderStrong: 'rgba(255,255,255,0.22)',
    borderAccent: lum < 0.08 ? 'rgba(255,255,255,0.20)' : hexToRgba(accentColor, 0.24),
    accentTint: hexToRgba(accentColor, 0.09),
    accentContrast,
    accentBtnBorder: needsBtnBorder ? 'rgba(255,255,255,0.28)' : 'transparent',
    text: '#FFFFFF',
    textSecondary: 'rgba(255,255,255,0.84)',
    textMuted: 'rgba(235,235,245,0.60)',
    tabBar: 'rgba(28, 28, 32, 0.52)',
    tabBarBorder: lum < 0.08 ? 'rgba(255,255,255,0.16)' : hexToRgba(accentColor, 0.22),
    tabActivePill: lum < 0.08 ? 'rgba(255,255,255,0.14)' : hexToRgba(accentColor, 0.20),
    tabIconActive: safeTabActive,
    tabIconInactive: 'rgba(255, 255, 255, 0.58)',
    miniBg: 'rgba(28, 28, 32, 0.52)',
    miniBorder: lum < 0.08 ? 'rgba(255,255,255,0.16)' : hexToRgba(accentColor, 0.22),
    modalBg: '#000000',
    sheetBg: '#141416',
    chipBg: '#1C1C1E',
    inputBg: '#141414',
    placeholder: '#71717A',
    statusBar: 'light-content',
  };
}

export const TYPOGRAPHY = {
  largeTitle: { fontSize: 32, fontWeight: '700' as const, letterSpacing: -0.5 },
  sectionTitle: { fontSize: 22, fontWeight: '700' as const, letterSpacing: -0.4 },
  cardTitle: { fontSize: 14.5, fontWeight: '600' as const, letterSpacing: -0.2 },
  cardSubtitle: { fontSize: 13, fontWeight: '400' as const },
};

export const LIGHT_COLORS: ThemeColors = buildThemeColors(false);
export const DARK_COLORS: ThemeColors = buildThemeColors(true);

interface ThemeContextValue {
  isDark: boolean;
  colors: ThemeColors;
  accentColor: string;
  setOverrideAccent: (hex: string | null) => void;
}

const LEGACY_THEME_KEYS = ['idmusic_theme_prefs_v1'];

const initialScheme = Appearance.getColorScheme();
const initialIsDark = initialScheme === 'dark';

const ThemeContext = createContext<ThemeContextValue>({
  isDark: initialIsDark,
  colors: initialIsDark ? DARK_COLORS : LIGHT_COLORS,
  accentColor: initialIsDark ? APPLE_MUSIC_ACCENT_DARK : APPLE_MUSIC_ACCENT_LIGHT,
  setOverrideAccent: () => {},
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const hookScheme = useColorScheme();
  const [scheme, setScheme] = useState<'light' | 'dark'>(() =>
    (hookScheme || Appearance.getColorScheme()) === 'dark' ? 'dark' : 'light',
  );
  const [overrideAccent, setOverrideAccentState] = useState<string | null>(null);

  const setOverrideAccent = useCallback((hex: string | null) => {
    if (hex && /^#[0-9A-Fa-f]{6}$/.test(hex)) {
      setOverrideAccentState(hex.toUpperCase());
    } else {
      setOverrideAccentState(null);
    }
  }, []);

  // Sync with useColorScheme() updates
  useEffect(() => {
    if (hookScheme === 'dark' || hookScheme === 'light') {
      setScheme(hookScheme);
    }
  }, [hookScheme]);

  // Live Appearance listener for instant OS Light/Dark transitions
  useEffect(() => {
    const sub = Appearance.addChangeListener(({ colorScheme }) => {
      if (colorScheme === 'dark' || colorScheme === 'light') {
        setScheme(colorScheme);
      }
    });
    return () => sub.remove();
  }, []);

  // Clear legacy manual theme/color key so existing installs strictly follow system mode
  useEffect(() => {
    for (const key of LEGACY_THEME_KEYS) {
      try { FastKV.delete(key); } catch {}
      try { NativeStorage.setItem(key, '').catch(() => {}); } catch {}
    }
  }, []);

  const isDark = scheme === 'dark';
  const baseAccent = isDark ? APPLE_MUSIC_ACCENT_DARK : APPLE_MUSIC_ACCENT_LIGHT;
  const accentColor = overrideAccent || baseAccent;

  const colors = useMemo(
    () => buildThemeColors(isDark, accentColor),
    [isDark, accentColor],
  );

  const value = useMemo(
    () => ({
      isDark,
      colors,
      accentColor,
      setOverrideAccent,
    }),
    [isDark, colors, accentColor, setOverrideAccent],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useAppTheme() {
  return useContext(ThemeContext);
}
