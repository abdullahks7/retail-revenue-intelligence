import { useMemo } from 'react';
import { useTheme } from '../../state/theme';

/** Categorical slots (fixed order, colour follows the entity). Validated reference palette. */
const CAT_LIGHT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const CAT_DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];

export interface ChartTheme {
  dark: boolean;
  text: string;
  muted: string;
  faint: string;
  grid: string;
  axis: string;
  surface: string;
  tooltipBg: string;
  tooltipBorder: string;
  accent: string;
  accentSoft: string;
  band80: string;
  band95: string;
  neg: string;
  pos: string;
  cat: string[];
  seq: string[];
  font: string;
}

export function useChartTheme(): ChartTheme {
  const { theme } = useTheme();
  return useMemo(() => {
    const dark = theme === 'dark';
    return {
      dark,
      text: dark ? '#e7eaee' : '#0f1419',
      muted: dark ? '#9ca5b0' : '#545e6c',
      faint: dark ? '#6e7783' : '#808a98',
      grid: dark ? 'rgba(255,255,255,0.06)' : 'rgba(15,20,25,0.07)',
      axis: dark ? 'rgba(255,255,255,0.14)' : 'rgba(15,20,25,0.16)',
      surface: dark ? '#101317' : '#ffffff',
      tooltipBg: dark ? 'rgba(20,24,29,0.96)' : 'rgba(255,255,255,0.98)',
      tooltipBorder: dark ? '#2a3039' : '#e4e7ec',
      accent: dark ? '#10b981' : '#059669',
      accentSoft: dark ? 'rgba(16,185,129,0.14)' : 'rgba(5,150,105,0.10)',
      band80: dark ? 'rgba(16,185,129,0.26)' : 'rgba(5,150,105,0.22)',
      band95: dark ? 'rgba(16,185,129,0.12)' : 'rgba(5,150,105,0.10)',
      neg: dark ? '#f87171' : '#c82832',
      pos: dark ? '#34d399' : '#047857',
      cat: dark ? CAT_DARK : CAT_LIGHT,
      seq: dark ? ['#0c231b', '#0b3b2b', '#065f46', '#047857', '#059669', '#10b981', '#34d399', '#6ee7b7'] : ['#ecfdf5', '#d1fae5', '#a7f3d0', '#6ee7b7', '#34d399', '#10b981', '#059669', '#047857'],
      font: '"Inter Variable", ui-sans-serif, system-ui, sans-serif',
    };
  }, [theme]);
}

/** Shared base option fragments. */
export function baseTooltip(t: ChartTheme) {
  return {
    backgroundColor: t.tooltipBg,
    borderColor: t.tooltipBorder,
    borderWidth: 1,
    padding: [8, 10] as [number, number],
    textStyle: { color: t.text, fontFamily: t.font, fontSize: 12 },
    extraCssText: 'border-radius:10px;box-shadow:0 10px 30px -10px rgba(0,0,0,.35);',
  };
}

export function axisCommon(t: ChartTheme) {
  return {
    axisLine: { lineStyle: { color: t.axis } },
    axisTick: { show: false },
    axisLabel: { color: t.faint, fontFamily: t.font, fontSize: 11 },
    splitLine: { lineStyle: { color: t.grid } },
  };
}

export function dot(color: string) {
  return `<span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${color};margin-right:6px"></span>`;
}
