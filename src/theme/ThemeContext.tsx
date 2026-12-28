import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { NativeStorage } from '../services/native';

export type AccentKey =
  | 'red'
  | 'blue'
  | 'gold'
  | 'purple'
  | 'emerald'
  | 'teal'
  | 'orange'
  | 'pink'
  | 'indigo'
  | 'mint'
  | 'rose'
  | 'sky'
  | 'amber'
  | 'slate';

export type ColorMode = 'light' | 'dark';

export interface AccentPreset {
  key: AccentKey;
  color: string;
  labelAr: string;
  labelEn: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { key: 'red', color: '#FA2D48', labelAr: 'الأحمر القرمزي', labelEn: 'Crimson Red' },
  { key: 'blue', color: '#0A84FF', labelAr: 'الأزرق الملكي', labelEn: 'Royal Blue' },
  { key: 'gold', color: '#F5B700', labelAr: 'الذهبي', labelEn: 'Gold' },
  { key: 'purple', color: '#AF52DE', labelAr: 'البنفسجي', labelEn: 'Purple' },
  { key: 'emerald', color: '#30D158', labelAr: 'الأخضر الزمردي', labelEn: 'Emerald' },
  { key: 'teal', color: '#00C7BE', labelAr: 'الفيروزي', labelEn: 'Teal' },
  { key: 'orange', color: '#FF6B00', labelAr: 'البرتقالي المرجاني', labelEn: 'Coral Orange' },
  { key: 'pink', color: '#FF2D55', labelAr: 'الوردي الساخن', labelEn: 'Hot Pink' },
  { key: 'indigo', color: '#5E5CE6', labelAr: 'النيلي', labelEn: 'Indigo' },
  { key: 'mint', color: '#34C759', labelAr: 'النعناعي', labelEn: 'Mint' },
  { key: 'rose', color: '#FF6482', labelAr: 'الوردي الناعم', labelEn: 'Rose' },
  { key: 'sky', color: '#38BDF8', labelAr: 'الأزرق السماوي', labelEn: 'Sky Blue' },
  { key: 'amber', color: '#FF9F0A', labelAr: 'العنبري', labelEn: 'Amber' },
  { key: 'slate', color: '#64748B', labelAr: 'الرمادي الأردوازي', labelEn: 'Slate' },
];

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(250,45,72,${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export interface ThemeColors {
  bg: string;
  card: string;
  cardAlt: string;
  border: string;
  borderStrong: string;
  borderAccent: string;
  accentTint: string;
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

export function buildThemeColors(isDark: boolean, accentColor: string): ThemeColors {
  if (!isDark) {
    return {
      bg: '#FFFFFF',
      card: '#F2F2F7',
      cardAlt: '#F7F7F7',
      border: 'rgba(0,0,0,0.09)',
      borderStrong: 'rgba(0,0,0,0.16)',
      borderAccent: hexToRgba(accentColor, 0.20),
      accentTint: hexToRgba(accentColor, 0.06),
      text: '#000000',
      textSecondary: '#555555',
      textMuted: '#666666',
      tabBar: 'rgba(250, 250, 253, 0.88)',
      tabBarBorder: hexToRgba(accentColor, 0.18),
      tabActivePill: hexToRgba(accentColor, 0.14),
      tabIconActive: accentColor,
      tabIconInactive: 'rgba(0, 0, 0, 0.52)',
      miniBg: 'rgba(250, 250, 253, 0.88)',
      miniBorder: hexToRgba(accentColor, 0.18),
      modalBg: '#FFFFFF',
      sheetBg: '#F7F7F9',
      chipBg: '#EAEAEF',
      inputBg: '#F2F2F7',
      placeholder: '#8E8E93',
      statusBar: 'dark-content',
    };
  }
  return {
    bg: '#000000',
    card: '#141414',
    cardAlt: '#1C1C1E',
    border: 'rgba(255,255,255,0.12)',
    borderStrong: 'rgba(255,255,255,0.22)',
    borderAccent: hexToRgba(accentColor, 0.24),
    accentTint: hexToRgba(accentColor, 0.09),
    text: '#FFFFFF',
    textSecondary: '#A0A0A0',
    textMuted: '#8E8E93',
    tabBar: 'rgba(22, 22, 26, 0.88)',
    tabBarBorder: hexToRgba(accentColor, 0.24),
    tabActivePill: hexToRgba(accentColor, 0.22),
    tabIconActive: accentColor,
    tabIconInactive: 'rgba(255, 255, 255, 0.58)',
    miniBg: 'rgba(22, 22, 26, 0.88)',
    miniBorder: hexToRgba(accentColor, 0.24),
    modalBg: '#000000',
    sheetBg: '#141416',
    chipBg: '#1C1C1E',
    inputBg: '#141414',
    placeholder: '#71717A',
    statusBar: 'light-content',
  };
}

export const LIGHT_COLORS: ThemeColors = buildThemeColors(false, ACCENT_PRESETS[0].color);
export const DARK_COLORS: ThemeColors = buildThemeColors(true, ACCENT_PRESETS[0].color);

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
  activeAccentPreset: AccentPreset;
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
  activeAccentPreset: ACCENT_PRESETS[0],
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
        const foundAccent = ACCENT_PRESETS.find((p) => p.key === parsed?.accentKey);
        const validAccent: AccentKey = foundAccent ? foundAccent.key : 'red';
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

  const activeAccentPreset = useMemo(
    () => ACCENT_PRESETS.find((p) => p.key === prefs.accentKey) || ACCENT_PRESETS[0],
    [prefs.accentKey],
  );
  const accentColor = activeAccentPreset.color;

  const colors = useMemo(
    () => buildThemeColors(isDark, accentColor),
    [isDark, accentColor],
  );

  const value = useMemo(
    () => ({ prefs, isDark, colors, accentColor, activeAccentPreset, setColorMode, setOledBlack, setAccentKey }),
    [prefs, isDark, colors, accentColor, activeAccentPreset, setColorMode, setOledBlack, setAccentKey],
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
  const c = buildThemeColors(prefs.colorMode !== 'light', accentColor);
  return {
    ...base,
    accent: accentColor,
    bg: c.bg,
    card: c.card,
    border: c.border,
    tabBar: c.tabBar,
  };
}
