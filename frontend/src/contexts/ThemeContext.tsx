import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { preferencesService } from '../api/services/entitiesPreferences';
import { useAuth } from './AuthContext';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface ThemePreset {
  name: string;
  hex: string;
}

export const DEFAULT_THEME_MODE: ThemeMode = 'light';
export const DEFAULT_ACCENT_COLOR = '#0F5E4E';

export const THEME_PRESETS: ThemePreset[] = [
  { name: 'Forest Emerald', hex: '#0F5E4E' },
  { name: 'Ocean Blue', hex: '#0369A1' },
  { name: 'Royal Indigo', hex: '#4F46E5' },
  { name: 'Electric Violet', hex: '#7C3AED' },
  { name: 'Crimson Rose', hex: '#BE123C' },
  { name: 'Warm Amber', hex: '#B45309' },
  { name: 'Deep Teal', hex: '#0D9488' },
  { name: 'Graphite Slate', hex: '#334155' },
];

const MODE_STORAGE_KEY = 'smartspend_theme_mode';
const ACCENT_STORAGE_KEY = 'smartspend_theme_accent';

export function normalizeHex(input: string, fallback = DEFAULT_ACCENT_COLOR): string {
  const cleaned = String(input || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase();
    return `#${expanded}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  return fallback;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeHex(hex).slice(1);
  return {
    r: parseInt(norm.slice(0, 2), 16),
    g: parseInt(norm.slice(2, 4), 16),
    b: parseInt(norm.slice(4, 6), 16),
  };
}

function mixHex(hex: string, target: { r: number; g: number; b: number }, amount: number): string {
  const { r, g, b } = hexToRgb(hex);
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const nr = clamp(r + (target.r - r) * amount);
  const ng = clamp(g + (target.g - g) * amount);
  const nb = clamp(b + (target.b - b) * amount);
  return `#${[nr, ng, nb].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const srgb = [r, g, b].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0]! + 0.7152 * srgb[1]! + 0.0722 * srgb[2]!;
}

function getContrastForeground(hex: string): string {
  return getRelativeLuminance(hex) > 0.45 ? '#111827' : '#FFFFFF';
}

function getSystemDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyThemeToDocument(mode: ThemeMode, accentHex: string): 'light' | 'dark' {
  const resolved: 'light' | 'dark' =
    mode === 'system' ? (getSystemDark() ? 'dark' : 'light') : mode;
  if (typeof document === 'undefined') return resolved;

  const normHex = normalizeHex(accentHex);
  const { r, g, b } = hexToRgb(normHex);
  const hoverHex =
    resolved === 'dark'
      ? mixHex(normHex, { r: 255, g: 255, b: 255 }, 0.14)
      : mixHex(normHex, { r: 0, g: 0, b: 0 }, 0.18);
  const inkHex =
    resolved === 'dark'
      ? getRelativeLuminance(normHex) < 0.25
        ? mixHex(normHex, { r: 255, g: 255, b: 255 }, 0.52)
        : normHex
      : normHex;
  const fgHex = getContrastForeground(normHex);

  const root = document.documentElement;
  root.classList.toggle('dark', resolved === 'dark');
  root.setAttribute('data-theme', resolved);
  root.style.colorScheme = resolved;
  root.style.setProperty('--ss-accent', normHex);
  root.style.setProperty('--ss-accent-hover', hoverHex);
  root.style.setProperty('--ss-accent-ink', inkHex);
  root.style.setProperty('--ss-accent-fg', fgHex);
  root.style.setProperty('--ss-accent-rgb', `${r}, ${g}, ${b}`);
  root.style.setProperty('--ss-accent-soft', `rgba(${r}, ${g}, ${b}, ${resolved === 'dark' ? 0.22 : 0.1})`);
  root.style.setProperty('--ss-accent-border', `rgba(${r}, ${g}, ${b}, ${resolved === 'dark' ? 0.45 : 0.28})`);

  return resolved;
}

interface ThemeContextValue {
  mode: ThemeMode;
  resolvedMode: 'light' | 'dark';
  accentColor: string;
  setMode: (mode: ThemeMode) => void;
  toggleDarkMode: () => void;
  setAccentColor: (hex: string) => void;
  saveThemePreferences: (nextMode?: ThemeMode, nextAccent?: string) => Promise<void>;
  resetTheme: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStoredMode(): ThemeMode {
  try {
    const raw = localStorage.getItem(MODE_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_THEME_MODE;
}

function readStoredAccent(): string {
  try {
    const raw = localStorage.getItem(ACCENT_STORAGE_KEY);
    if (raw) return normalizeHex(raw);
  } catch {
    // ignore storage errors
  }
  return DEFAULT_ACCENT_COLOR;
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [mode, setModeState] = useState<ThemeMode>(readStoredMode);
  const [accentColor, setAccentColorState] = useState<string>(readStoredAccent);
  const [resolvedMode, setResolvedMode] = useState<'light' | 'dark'>(() =>
    applyThemeToDocument(readStoredMode(), readStoredAccent()),
  );

  // Sync DOM theme variables immediately on change and track OS system preference when mode === 'system'
  useEffect(() => {
    setResolvedMode(applyThemeToDocument(mode, accentColor));
    if (mode !== 'system' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setResolvedMode(applyThemeToDocument('system', accentColor));
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [mode, accentColor]);

  // Hydrate saved uiTheme preference when authenticated user logs in
  useEffect(() => {
    if (!user || import.meta.env.VITEST) return;
    let active = true;
    void preferencesService
      .list()
      .then((prefs) => {
        if (!active) return;
        const themePref = prefs.find((p) => p.preferenceKey === 'uiTheme');
        if (!themePref) return;
        const val = themePref.preferenceValue;
        if (val.mode === 'light' || val.mode === 'dark' || val.mode === 'system') {
          setModeState(val.mode);
          try {
            localStorage.setItem(MODE_STORAGE_KEY, val.mode);
          } catch {
            // ignore
          }
        }
        if (typeof val.accentColor === 'string') {
          const norm = normalizeHex(val.accentColor);
          setAccentColorState(norm);
          try {
            localStorage.setItem(ACCENT_STORAGE_KEY, norm);
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      localStorage.setItem(MODE_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const setAccentColor = useCallback((hex: string) => {
    const norm = normalizeHex(hex);
    setAccentColorState(norm);
    try {
      localStorage.setItem(ACCENT_STORAGE_KEY, norm);
    } catch {
      // ignore
    }
  }, []);

  const toggleDarkMode = useCallback(() => {
    const next: ThemeMode = resolvedMode === 'dark' ? 'light' : 'dark';
    setMode(next);
    if (user && !import.meta.env.VITEST) {
      void preferencesService.upsert('uiTheme', { mode: next, accentColor }).catch(() => {});
    }
  }, [resolvedMode, setMode, user, accentColor]);

  const saveThemePreferences = useCallback(
    async (nextMode = mode, nextAccent = accentColor) => {
      const norm = normalizeHex(nextAccent);
      setMode(nextMode);
      setAccentColor(norm);
      if (user) {
        await preferencesService.upsert('uiTheme', {
          mode: nextMode,
          accentColor: norm,
        });
      }
    },
    [mode, accentColor, setMode, setAccentColor, user],
  );

  const resetTheme = useCallback(async () => {
    await saveThemePreferences(DEFAULT_THEME_MODE, DEFAULT_ACCENT_COLOR);
  }, [saveThemePreferences]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      resolvedMode,
      accentColor,
      setMode,
      toggleDarkMode,
      setAccentColor,
      saveThemePreferences,
      resetTheme,
    }),
    [
      mode,
      resolvedMode,
      accentColor,
      setMode,
      toggleDarkMode,
      setAccentColor,
      saveThemePreferences,
      resetTheme,
    ],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      mode: DEFAULT_THEME_MODE,
      resolvedMode: 'light',
      accentColor: DEFAULT_ACCENT_COLOR,
      setMode: () => {},
      toggleDarkMode: () => {},
      setAccentColor: () => {},
      saveThemePreferences: async () => {},
      resetTheme: async () => {},
    };
  }
  return ctx;
}
