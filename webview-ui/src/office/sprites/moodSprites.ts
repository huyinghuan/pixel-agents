/**
 * Pixel-art mood emote badges resolved from `mood-sprites.json` into
 * SpriteData matrices (cached per zoom level via `getCachedSprite`).
 */

import type { MoodEmoteKind, SpriteData } from '../types.js';
import moodSpritesData from './mood-sprites.json';

interface RawMoodSprite {
  palette: Record<string, string>;
  pixels: string[][];
}

function resolveSprite(raw: RawMoodSprite): SpriteData {
  return raw.pixels.map((row) => row.map((key) => raw.palette[key] ?? key));
}

const MOOD_SPRITES: Record<MoodEmoteKind, SpriteData> = {
  anger: resolveSprite(moodSpritesData.anger),
  sweat: resolveSprite(moodSpritesData.sweat),
  tired: resolveSprite(moodSpritesData.tired),
  smash: resolveSprite(moodSpritesData.smash),
  relief: resolveSprite(moodSpritesData.relief),
  zzz: resolveSprite(moodSpritesData.zzz),
  startled: resolveSprite(moodSpritesData.startled),
  shy: resolveSprite(moodSpritesData.shy),
};

export function getMoodEmoteSprite(kind: MoodEmoteKind): SpriteData {
  return MOOD_SPRITES[kind];
}
