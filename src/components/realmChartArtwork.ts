import type { RealmArtwork } from '../domain/avatar';

interface ChartArtwork { label: string; file: string; x: number; y: number; width: number; height: number }

/** Neutral emblem for the public edition. */
export const REALM_CHART_ARTWORK = {
  "dou-zhi-qi": {"label": "斗之气", "file": "focus.svg", "x": 30, "y": 60, "width": 180, "height": 180},
  "dou-zhe": {"label": "斗者", "file": "focus.svg", "x": 30, "y": 60, "width": 180, "height": 180},
  "dou-shi": {"label": "斗师", "file": "focus.svg", "x": 30, "y": 60, "width": 180, "height": 180},
  "da-dou-shi": {"label": "大斗师", "file": "focus.svg", "x": 30, "y": 60, "width": 180, "height": 180},
  "dou-ling": {"label": "斗灵", "file": "focus.svg", "x": 30, "y": 60, "width": 180, "height": 180},
  "dou-wang": {"label": "斗王", "file": "focus.svg", "x": 30, "y": 60, "width": 180, "height": 180},
  "dou-huang": {"label": "斗皇", "file": "focus.svg", "x": 30, "y": 60, "width": 180, "height": 180},
  "dou-zong": {"label": "斗宗", "file": "focus.svg", "x": 30, "y": 60, "width": 180, "height": 180},
  "dou-zun": {"label": "斗尊", "file": "focus.svg", "x": 30, "y": 60, "width": 180, "height": 180},
  "jiu-zhuan": {"label": "九转斗尊巅峰", "file": "focus.svg", "x": 30, "y": 60, "width": 180, "height": 180},
  "ban-sheng": {"label": "半圣", "file": "focus.svg", "x": 30, "y": 60, "width": 180, "height": 180},
  "dou-sheng": {"label": "斗圣", "file": "focus.svg", "x": 30, "y": 60, "width": 180, "height": 180},
  "dou-di": {"label": "斗帝", "file": "focus.svg", "x": 30, "y": 60, "width": 180, "height": 180},
} as const satisfies Record<RealmArtwork, ChartArtwork>;
