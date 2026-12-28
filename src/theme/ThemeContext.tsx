import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { NativeStorage } from '../services/native';

export type AccentKey = 'red' | 'gold' | 'blue' | 'purple';
export type ColorMode = 'light' | 'dark';

export interface AccentPreset {
  key: AccentKey;
  color: string;
  labelAr: string;
  labelEn: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { key: 'red', color: '#FA2D48', labelAr: 'الأحمر (الافتراضي)', labelEn: 'Red (Default)' },
  { key: 'gold', color: '#F5B700', labelAr: 'الذهبي', labelEn: 'Gold' },
  { key: 'blue', color: '#0A84FF', labelAr: 'الأزرق', labelEn: 'Blue' },
  { key: 'purple', color: '#AF52DE', labelAr: 'البنفسجي', labelEn: 'Purple' },
];

export interface ThemeColors {
  bg: string;
  card: string;
  cardAlt: string;
  border: string;
  borderStrong: string;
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

export const LIGHT_COLORS: ThemeColors = {
  bg: '#FFFFFF',
  card: '#F2F2F7',
  cardAlt: '#F7F7F7',
  border: 'rgba(0,0,0,0.09)',
  borderStrong: 'rgba(0,0,0,0.16)',
  text: '#000000',
  textSecondary: '#555555',
  textMuted: '#666666',
  tabBar: 'rgba(248, 248, 252, 0.72)',
  tabBarBorder: 'rgba(0, 0, 0, 0.08)',
  tabActivePill: 'rgba(0, 0, 0, 0.08)',
  tabIconActive: '#000000',
  tabIconInactive: 'rgba(0, 0, 0, 0.52)',
  miniBg: 'rgba(248, 248, 252, 0.72)',
  miniBorder: 'rgba(0, 0, 0, 0.08)',
  modalBg: '#FFFFFF',
  sheetBg: '#F7F7F9',
  chipBg: '#EAEAEF',
  inputBg: '#F2F2F7',
  placeholder: '#8E8E93',
  statusBar: 'dark-content',
};

export const DARK_COLORS: ThemeColors = {
  bg: '#000000',
  card: '#141414',
  cardAlt: '#1C1C1E',
  border: 'rgba(255,255,255,0.12)',
  borderStrong: 'rgba(255,255,255,0.22)',
  text: '#FFFFFF',
  textSecondary: '#A0A0A0',
  textMuted: '#8E8E93',
  tabBar: 'rgba(24, 24, 28, 0.72)',
  tabBarBorder: 'rgba(255, 255, 255, 0.16)',
  tabActivePill: 'rgba(255, 255, 255, 0.14)',
  tabIconActive: '#FFFFFF',
  tabIconInactive: 'rgba(255, 255, 255, 0.58)',
  miniBg: 'rgba(24, 24, 28, 0.72)',
  miniBorder: 'rgba(255, 255, 255, 0.16)',
  modalBg: '#000000',
  sheetBg: '#141416',
  chipBg: '#1C1C1E',
  inputBg: '#141414',
  placeholder: '#71717A',
  statusBar: 'light-content',
};

export interface ThemePrefs {
  colorMode: ColorMode;
  oledBlack: boolean;
  accentKey: AccentKey;
}

interface ThemeContextValue {
  prefs: ThemePrefs;
  isDark: boolean;
  colors: ThemeColors;
  accentColor: string;
  setColorMode: (mode: ColorMode) => void;
  setOledBlack: (enabled: boolean) => void;
  setAccentKey: (key: AccentKey) => void;
}

const STORAGE_KEY = 'idmusic_theme_prefs_v1';
const DEFAULT_PREFS: ThemePrefs = { colorMode: 'dark', oledBlack: true, accentKey: 'red' };

const ThemeContext = createContext<ThemeContextValue>({
  prefs: DEFAULT_PREFS,
  isDark: true,
  colors: DARK_COLORS,
  accentColor: ACCENT_PRESETS[0].color,
  setColorMode: () => {},
  setOledBlack: () => {},
  setAccentKey: () => {},
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [prefs, setPrefs] = useState<ThemePrefs>(DEFAULT_PREFS);

  useEffect(() => {
    (async () => {
      try {
        const raw = await NativeStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        const validAccent: AccentKey =
          parsed?.accentKey === 'gold' || parsed?.accentKey === 'blue' || parsed?.accentKey === 'purple'
            ? parsed.accentKey
            : 'red';
        const validMode: ColorMode = parsed?.colorMode === 'light' ? 'light' : 'dark';
        setPrefs({
          colorMode: validMode,
          oledBlack: parsed?.oledBlack === undefined ? true : Boolean(parsed.oledBlack),
          accentKey: validAccent,
        });
      } catch {}
    })();
  }, []);

  const setColorMode = useCallback((mode: ColorMode) => {
    setPrefs((prev) => {
      const next: ThemePrefs = { ...prev, colorMode: mode };
      NativeStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const setOledBlack = useCallback((enabled: boolean) => {
    setPrefs((prev) => {
      const next: ThemePrefs = { ...prev, oledBlack: enabled };
      NativeStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const setAccentKey = useCallback((key: AccentKey) => {
    setPrefs((prev) => {
      const next: ThemePrefs = { ...prev, accentKey: key };
      NativeStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const isDark = prefs.colorMode !== 'light';
  const colors = isDark ? DARK_COLORS : LIGHT_COLORS;

  const accentColor = useMemo(
    () => ACCENT_PRESETS.find((p) => p.key === prefs.accentKey)?.color || ACCENT_PRESETS[0].color,
    [prefs.accentKey],
  );

  const value = useMemo(
    () => ({ prefs, isDark, colors, accentColor, setColorMode, setOledBlack, setAccentKey }),
    [prefs, isDark, colors, accentColor, setColorMode, setOledBlack, setAccentKey],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useAppTheme() {
  return useContext(ThemeContext);
}

export function applyThemePrefs<T extends { accent: string; bg: string; card: string; border: string; tabBar: string }>(
  base: T,
  prefs: ThemePrefs,
  accentColor: string,
): T {
  const c = prefs.colorMode === 'light' ? LIGHT_COLORS : DARK_COLORS;
  return {
    ...base,
    accent: accentColor,
    bg: c.bg,
    card: c.card,
    border: c.border,
    tabBar: c.tabBar,
  };
}
