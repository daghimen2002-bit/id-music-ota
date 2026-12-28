import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { NativeStorage } from '../services/native';

export type AccentKey = 'red' | 'gold' | 'blue' | 'purple';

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

export interface ThemePrefs {
  oledBlack: boolean;
  accentKey: AccentKey;
}

interface ThemeContextValue {
  prefs: ThemePrefs;
  accentColor: string;
  setOledBlack: (enabled: boolean) => void;
  setAccentKey: (key: AccentKey) => void;
}

const STORAGE_KEY = 'idmusic_theme_prefs_v1';
const DEFAULT_PREFS: ThemePrefs = { oledBlack: false, accentKey: 'red' };

const ThemeContext = createContext<ThemeContextValue>({
  prefs: DEFAULT_PREFS,
  accentColor: ACCENT_PRESETS[0].color,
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
        setPrefs({
          oledBlack: Boolean(parsed?.oledBlack),
          accentKey: validAccent,
        });
      } catch {}
    })();
  }, []);

  const persistPrefs = useCallback((next: ThemePrefs) => {
    setPrefs(next);
    NativeStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const setOledBlack = useCallback(
    (enabled: boolean) => {
      setPrefs((prev) => {
        const next = { ...prev, oledBlack: enabled };
        NativeStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [],
  );

  const setAccentKey = useCallback(
    (key: AccentKey) => {
      setPrefs((prev) => {
        const next = { ...prev, accentKey: key };
        NativeStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [],
  );

  const accentColor = useMemo(
    () => ACCENT_PRESETS.find((p) => p.key === prefs.accentKey)?.color || ACCENT_PRESETS[0].color,
    [prefs.accentKey],
  );

  const value = useMemo(
    () => ({ prefs, accentColor, setOledBlack, setAccentKey }),
    [prefs, accentColor, setOledBlack, setAccentKey],
  );

  // Keep reference to persistPrefs unused-free
  void persistPrefs;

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
  return {
    ...base,
    accent: accentColor,
    ...(prefs.oledBlack
      ? {
          bg: '#000000',
          card: 'rgba(255,255,255,0.055)',
          border: 'rgba(255,255,255,0.14)',
          tabBar: 'rgba(0,0,0,0.92)',
        }
      : {}),
  };
}
