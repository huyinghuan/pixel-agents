/**
 * Per-browser preferences for character moods, easter-egg animations, and
 * their 8-bit sound effects. Mirrors `officeRadio` (localStorage-backed,
 * defaults ON so every office gets the animations right away and users can
 * switch either visuals or sound effects off at any time in Settings).
 */

import { useSyncExternalStore } from 'react';

import { MOOD_STORAGE_KEY } from '../constants.js';

export interface MoodSettings {
  /** Whether character moods, animations, and easter eggs run (default: true). */
  enabled: boolean;
  /** Whether 8-bit mood sound effects play (default: true). */
  soundEnabled: boolean;
}

const DEFAULTS: MoodSettings = {
  enabled: true,
  soundEnabled: true,
};

function loadStored(): MoodSettings {
  try {
    if (typeof localStorage === 'undefined') return DEFAULTS;
    const raw = JSON.parse(localStorage.getItem(MOOD_STORAGE_KEY) ?? '{}') as Partial<MoodSettings>;
    return {
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULTS.enabled,
      soundEnabled:
        typeof raw.soundEnabled === 'boolean' ? raw.soundEnabled : DEFAULTS.soundEnabled,
    };
  } catch {
    return DEFAULTS;
  }
}

function saveStored(next: MoodSettings): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(MOOD_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage may be unavailable in restricted frames
  }
}

let current: MoodSettings = loadStored();
const listeners = new Set<() => void>();

function update(patch: Partial<MoodSettings>): void {
  const next: MoodSettings = { ...current, ...patch };
  if (next.enabled === current.enabled && next.soundEnabled === current.soundEnabled) return;
  current = next;
  saveStored(next);
  for (const listener of listeners) listener();
}

/** Synchronous snapshot for the canvas game loop and sound dispatcher. */
export function moodSettings(): MoodSettings {
  return current;
}

export function setMoodsEnabled(enabled: boolean): void {
  update({ enabled });
}

export function setMoodSoundsEnabled(soundEnabled: boolean): void {
  update({ soundEnabled });
}

export function subscribeMoodSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** React hook that re-renders whenever the mood settings change. */
export function useMoodSettings(): MoodSettings {
  return useSyncExternalStore(subscribeMoodSettings, moodSettings);
}

/** Tests only: reset in-memory settings and clear persisted storage. */
export function resetMoodSettingsForTests(): void {
  current = { ...DEFAULTS };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(MOOD_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
  for (const listener of listeners) listener();
}
