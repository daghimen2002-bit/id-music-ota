import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { NativeStorage } from '../services/native';
import { FastKV } from '../services/nativeV3';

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

function hslToHex(h: number, s: number, l: number): string {
  const sn = s / 100;
  const ln = l / 100;
  const a = sn * Math.min(ln, 1 - ln);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const col = ln - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * col)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

// Native iOS 12 columns × 10 rows (120 swatches) color grid
const SPECTRUM_HUES = [192, 212, 236, 268, 305, 344, 8, 24, 38, 52, 78, 132];
const SPECTRUM_LIGHTNESS = [18, 26, 34, 42, 50, 58, 66, 74, 84];
const SPECTRUM_SATURATION = [88, 90, 92, 94, 96, 94, 90, 86, 82];

export const IOS_COLOR_GRID: string[][] = [
  // Row 1: 12-step grayscale from pure white (#FFFFFF) to pure black (#000000)
  ['#FFFFFF', '#EBEBEB', '#D6D6D6', '#C2C2C2', '#ADADAD', '#999999', '#858585', '#707070', '#5C5C5C', '#474747', '#2B2B2B', '#000000'],
  // Rows 2-10: 12 hues stepping from deep dark shades to vibrant saturated to pale pastel
  ...SPECTRUM_LIGHTNESS.map((l, rowIdx) =>
    SPECTRUM_HUES.map((h) => hslToHex(h, SPECTRUM_SATURATION[rowIdx], l)),
  ),
];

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

export function isLightColor(hex: string): boolean {
  return getRelativeLuminance(hex) > 0.65;
}

export function getColorName(hex: string, isRTL: boolean): string {
  const { r, g, b } = hexToRgb(hex);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = ((max + min) / 2) * 100;

  let s = 0;
  let h = 0;
  if (d > 0) {
    s = (d / (1 - Math.abs(2 * (l / 100) - 1))) * 100;
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }

  const pick = (ar: string, en: string) => (isRTL ? ar : en);

  if (s < 12) {
    if (l >= 96) return pick('أبيض', 'White');
    if (l >= 76) return pick('رمادي فاتح', 'Light Gray');
    if (l >= 48) return pick('رمادي', 'Gray');
    if (l >= 24) return pick('فحمي', 'Charcoal');
    if (l >= 6) return pick('رمادي داكن', 'Dark Charcoal');
    return pick('أسود', 'Black');
  }

  if (h >= 340 || h < 14) {
    if (l < 30) return pick('عنابي', 'Burgundy');
    if (l > 68) return pick('وردي ناعم', 'Soft Rose');
    return pick('أحمر قرمزي', 'Crimson');
  }
  if (h < 30) {
    if (l > 65) return pick('خوخي', 'Peach');
    return pick('مرجاني', 'Coral');
  }
  if (h < 45) {
    if (l < 32) return pick('برونزي', 'Bronze');
    return pick('كهرماني', 'Amber');
  }
  if (h < 62) {
    if (l > 68) return pick('ذهبي فاتح', 'Light Gold');
    return pick('ذهبي', 'Gold');
  }
  if (h < 95) return pick('ليموني', 'Lime');
  if (h < 150) {
    if (l < 32) return pick('أخضر داكن', 'Forest Green');
    if (l > 66) return pick('أخضر نعناعي', 'Mint');
    return pick('أخضر زمردي', 'Emerald');
  }
  if (h < 200) {
    if (l > 68) return pick('أزرق مائي', 'Aqua');
    return pick('فيروزي', 'Teal');
  }
  if (h < 225) {
    if (l > 62) return pick('أزرق سماوي', 'Sky Blue');
    if (l < 30) return pick('كحلي', 'Navy Blue');
    return pick('أزرق ملكي', 'Royal Blue');
  }
  if (h < 252) {
    if (l < 32) return pick('نيلي داكن', 'Deep Indigo');
    return pick('نيلي', 'Indigo');
  }
  if (h < 285) {
    if (l > 66) return pick('لافندر', 'Lavender');
    return pick('بنفسجي', 'Purple');
  }
  if (h < 325) {
    if (l > 68) return pick('أوركيد', 'Orchid');
    return pick('أرجواني', 'Magenta');
  }
  return pick('وردي', 'Rose');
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

export function buildThemeColors(isDark: boolean, accentColor: string): ThemeColors {
  const accentContrast = getContrastTextColor(accentColor);
  const lum = getRelativeLuminance(accentColor);
  // If accent is nearly white in Light Mode or nearly black in Dark Mode, add a subtle border safeguard
  const needsBtnBorder = (!isDark && lum > 0.78) || (isDark && lum < 0.08);

  if (!isDark) {
    // In Light Mode, if user picks pure white or very pale pastel, ensure active tab icon remains visible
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

  // In Dark Mode, if user picks pure black or very dark shade, ensure active tab icon remains visible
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

export const LIGHT_COLORS: ThemeColors = buildThemeColors(false, ACCENT_PRESETS[0].color);
export const DARK_COLORS: ThemeColors = buildThemeColors(true, ACCENT_PRESETS[0].color);

export interface ThemePrefs {
  colorMode: ColorMode;
  oledBlack: boolean;
  accentKey: AccentKey;
  accentHex?: string;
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
  setAccentColor: (hex: string) => void;
  setOverrideAccent: (hex: string | null) => void;
}

const STORAGE_KEY = 'idmusic_theme_prefs_v1';
const DEFAULT_PREFS: ThemePrefs = { colorMode: 'dark', oledBlack: true, accentKey: 'red', accentHex: '#FA2D48' };

const ThemeContext = createContext<ThemeContextValue>({
  prefs: DEFAULT_PREFS,
  isDark: true,
  colors: DARK_COLORS,
  accentColor: ACCENT_PRESETS[0].color,
  activeAccentPreset: ACCENT_PRESETS[0],
  setColorMode: () => {},
  setOledBlack: () => {},
  setAccentKey: () => {},
  setAccentColor: () => {},
  setOverrideAccent: () => {},
});

function parseThemePrefs(raw: string | null | undefined): ThemePrefs | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const foundAccent = ACCENT_PRESETS.find((p) => p.key === parsed?.accentKey);
    const validAccent: AccentKey = foundAccent ? foundAccent.key : 'red';
    const validHex =
      typeof parsed?.accentHex === 'string' && /^#[0-9A-Fa-f]{6}$/.test(parsed.accentHex)
        ? parsed.accentHex.toUpperCase()
        : undefined;
    const validMode: ColorMode = parsed?.colorMode === 'light' ? 'light' : 'dark';
    return {
      colorMode: validMode,
      oledBlack: parsed?.oledBlack === undefined ? true : Boolean(parsed.oledBlack),
      accentKey: validAccent,
      accentHex: validHex,
    };
  } catch {
    return null;
  }
}

function readThemePrefsSync(): ThemePrefs {
  try {
    const raw = FastKV.getString(STORAGE_KEY);
    const parsed = parseThemePrefs(raw);
    if (parsed) return parsed;
  } catch {}
  return DEFAULT_PREFS;
}

function persistThemePrefs(next: ThemePrefs): void {
  const raw = JSON.stringify(next);
  try { FastKV.set(STORAGE_KEY, raw); } catch {}
  NativeStorage.setItem(STORAGE_KEY, raw).catch(() => {});
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [prefs, setPrefs] = useState<ThemePrefs>(() => readThemePrefsSync());

  useEffect(() => {
    (async () => {
      try {
        const raw = await NativeStorage.getItem(STORAGE_KEY);
        const parsed = parseThemePrefs(raw);
        if (!parsed) return;
        try { FastKV.set(STORAGE_KEY, JSON.stringify(parsed)); } catch {}
        setPrefs(parsed);
      } catch {}
    })();
  }, []);

  const setColorMode = useCallback((mode: ColorMode) => {
    setPrefs((prev) => {
      const next: ThemePrefs = { ...prev, colorMode: mode };
      persistThemePrefs(next);
      return next;
    });
  }, []);

  const setOledBlack = useCallback((enabled: boolean) => {
    setPrefs((prev) => {
      const next: ThemePrefs = { ...prev, oledBlack: enabled };
      persistThemePrefs(next);
      return next;
    });
  }, []);

  const setAccentKey = useCallback((key: AccentKey) => {
    const preset = ACCENT_PRESETS.find((p) => p.key === key) || ACCENT_PRESETS[0];
    setPrefs((prev) => {
      const next: ThemePrefs = { ...prev, accentKey: key, accentHex: preset.color };
      persistThemePrefs(next);
      return next;
    });
  }, []);

  const setAccentColor = useCallback((hex: string) => {
    const normalized = hex.toUpperCase();
    const matched = ACCENT_PRESETS.find((p) => p.color.toUpperCase() === normalized);
    setPrefs((prev) => {
      const next: ThemePrefs = {
        ...prev,
        accentKey: matched ? matched.key : prev.accentKey,
        accentHex: normalized,
      };
      persistThemePrefs(next);
      return next;
    });
  }, []);

  const isDark = prefs.colorMode !== 'light';

  const activeAccentPreset = useMemo(() => {
    if (prefs.accentHex) {
      const exact = ACCENT_PRESETS.find((p) => p.color.toUpperCase() === prefs.accentHex?.toUpperCase());
      if (exact) return exact;
      return {
        key: prefs.accentKey,
        color: prefs.accentHex,
        labelAr: prefs.accentHex,
        labelEn: prefs.accentHex,
      };
    }
    return ACCENT_PRESETS.find((p) => p.key === prefs.accentKey) || ACCENT_PRESETS[0];
  }, [prefs.accentKey, prefs.accentHex]);

  const [overrideAccent, setOverrideAccentState] = useState<string | null>(null);
  const setOverrideAccent = useCallback((hex: string | null) => {
    if (hex && /^#[0-9A-Fa-f]{6}$/.test(hex)) {
      setOverrideAccentState(hex.toUpperCase());
    } else {
      setOverrideAccentState(null);
    }
  }, []);

  const accentColor = overrideAccent || activeAccentPreset.color;

  const colors = useMemo(
    () => buildThemeColors(isDark, accentColor),
    [isDark, accentColor],
  );

  const value = useMemo(
    () => ({
      prefs,
      isDark,
      colors,
      accentColor,
      activeAccentPreset,
      setColorMode,
      setOledBlack,
      setAccentKey,
      setAccentColor,
      setOverrideAccent,
    }),
    [prefs, isDark, colors, accentColor, activeAccentPreset, setColorMode, setOledBlack, setAccentKey, setAccentColor, setOverrideAccent],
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
