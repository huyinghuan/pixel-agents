/**
 * Lightweight procedural 8-bit Web Audio sound effects for character moods,
 * keyboard smashes, steam puffs, naps, pokes, and pet hearts.
 *
 * Gated by `moodSettings().soundEnabled` (Settings → Sound → Character Mood
 * Sounds) and scaled by the office's Chime Volume. Never plays if audio is
 * unavailable or muted.
 */

import { SOUND_VOLUME_DEFAULT } from '../../../core/src/soundSetting.js';
import { getSharedAudioContext } from '../audioContext.js';
import { MOOD_SOUND_BASE_VOLUME, MOOD_SOUND_COOLDOWN_MS } from '../constants.js';
import { officeSettings } from '../settings/settingsStore.js';
import { moodSettings } from './moodSettings.js';

export type MoodSoundKind =
  | 'anger'
  | 'tired'
  | 'smash'
  | 'relief'
  | 'cheer'
  | 'spawn'
  | 'steam'
  | 'zzz'
  | 'pokeBusy'
  | 'pokeIdle'
  | 'petHeart';

const lastPlayedAt = new Map<MoodSoundKind, number>();
let cachedNoiseBuffer: AudioBuffer | null = null;
let cachedNoiseSampleRate = 0;

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseSampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const len = Math.max(1, Math.floor(ctx.sampleRate * 0.35));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Deterministic 15-bit LFSR noise for authentic retro 8-bit crunch
  let lfsr = 0x7fff;
  for (let i = 0; i < len; i++) {
    const bit = ((lfsr >> 0) ^ (lfsr >> 1)) & 1;
    lfsr = (lfsr >> 1) | (bit << 14);
    data[i] = (lfsr & 1 ? 1 : -1) * 0.7;
  }
  cachedNoiseBuffer = buffer;
  cachedNoiseSampleRate = ctx.sampleRate;
  return buffer;
}

function scheduleTone(
  ctx: AudioContext,
  opts: {
    type: OscillatorType;
    startHz: number;
    endHz?: number;
    offset: number;
    duration: number;
    gain: number;
  },
): void {
  const t = ctx.currentTime + opts.offset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.startHz, t);
  if (opts.endHz !== undefined && opts.endHz !== opts.startHz) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endHz), t + opts.duration);
  }

  gain.gain.setValueAtTime(Math.max(0.0001, opts.gain), t);
  gain.gain.exponentialRampToValueAtTime(0.0005, t + opts.duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + opts.duration + 0.01);
}

function scheduleNoise(
  ctx: AudioContext,
  opts: {
    filterType: BiquadFilterType;
    filterHz: number;
    q?: number;
    offset: number;
    duration: number;
    gain: number;
  },
): void {
  const t = ctx.currentTime + opts.offset;
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = opts.filterType;
  filter.frequency.setValueAtTime(opts.filterHz, t);
  if (opts.q !== undefined) filter.Q.setValueAtTime(opts.q, t);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(Math.max(0.0001, opts.gain), t);
  gain.gain.exponentialRampToValueAtTime(0.0005, t + opts.duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(t);
  src.stop(t + opts.duration + 0.01);
}

function synthesize(ctx: AudioContext, kind: MoodSoundKind, level: number): void {
  switch (kind) {
    case 'anger':
      // Short grumpy double square blip ("grr-mph!")
      scheduleTone(ctx, {
        type: 'square',
        startHz: 260,
        endHz: 195,
        offset: 0,
        duration: 0.08,
        gain: level * 0.55,
      });
      scheduleTone(ctx, {
        type: 'square',
        startHz: 215,
        endHz: 145,
        offset: 0.085,
        duration: 0.11,
        gain: level * 0.65,
      });
      break;

    case 'tired':
      // Soft descending sigh
      scheduleTone(ctx, {
        type: 'triangle',
        startHz: 390,
        endHz: 210,
        offset: 0,
        duration: 0.28,
        gain: level * 0.75,
      });
      break;

    case 'smash': {
      // Rhythmic 8-bit keyboard smash bursts + flying keycap ping
      const hits = [0, 0.13, 0.25, 0.39, 0.54, 0.72];
      for (let i = 0; i < hits.length; i++) {
        const at = hits[i];
        const heavy = i % 2 === 0;
        scheduleNoise(ctx, {
          filterType: 'bandpass',
          filterHz: heavy ? 520 : 1200,
          q: 1.2,
          offset: at,
          duration: heavy ? 0.09 : 0.06,
          gain: level * (heavy ? 1.15 : 0.85),
        });
        scheduleTone(ctx, {
          type: 'square',
          startHz: heavy ? 165 : 240,
          endHz: 68,
          offset: at,
          duration: 0.075,
          gain: level * 0.6,
        });
      }
      // Flying keycap clink at the end
      scheduleTone(ctx, {
        type: 'triangle',
        startHz: 940,
        endHz: 520,
        offset: 0.84,
        duration: 0.12,
        gain: level * 0.5,
      });
      break;
    }

    case 'relief':
      // Breezy ascending 3-note chime (C5 -> E5 -> G5)
      scheduleTone(ctx, {
        type: 'triangle',
        startHz: 523.25,
        offset: 0,
        duration: 0.1,
        gain: level * 0.65,
      });
      scheduleTone(ctx, {
        type: 'triangle',
        startHz: 659.25,
        offset: 0.075,
        duration: 0.11,
        gain: level * 0.7,
      });
      scheduleTone(ctx, {
        type: 'sine',
        startHz: 783.99,
        offset: 0.15,
        duration: 0.18,
        gain: level * 0.75,
      });
      break;

    case 'cheer':
      // Cheerful 8-bit victory arpeggio (C5 -> E5 -> G5 -> C6) for a finished sub-agent
      scheduleTone(ctx, {
        type: 'square',
        startHz: 523.25,
        offset: 0,
        duration: 0.08,
        gain: level * 0.45,
      });
      scheduleTone(ctx, {
        type: 'square',
        startHz: 659.25,
        offset: 0.065,
        duration: 0.08,
        gain: level * 0.48,
      });
      scheduleTone(ctx, {
        type: 'square',
        startHz: 783.99,
        offset: 0.13,
        duration: 0.085,
        gain: level * 0.5,
      });
      scheduleTone(ctx, {
        type: 'triangle',
        startHz: 1046.5,
        offset: 0.195,
        duration: 0.22,
        gain: level * 0.72,
      });
      break;

    case 'spawn':
      // Crisp 8-bit teleport-in chirp when a Codex agent enters the office
      scheduleTone(ctx, {
        type: 'triangle',
        startHz: 329.63,
        endHz: 659.25,
        offset: 0,
        duration: 0.11,
        gain: level * 0.55,
      });
      scheduleTone(ctx, {
        type: 'sine',
        startHz: 587.33,
        offset: 0.08,
        duration: 0.1,
        gain: level * 0.5,
      });
      scheduleTone(ctx, {
        type: 'triangle',
        startHz: 880,
        offset: 0.145,
        duration: 0.18,
        gain: level * 0.65,
      });
      break;

    case 'steam':
      // Short filtered hiss like a kettle / overheated CPU
      scheduleNoise(ctx, {
        filterType: 'highpass',
        filterHz: 2400,
        offset: 0,
        duration: 0.22,
        gain: level * 0.55,
      });
      break;

    case 'zzz':
      // Very gentle low snoring bubble rise
      scheduleTone(ctx, {
        type: 'sine',
        startHz: 185,
        endHz: 240,
        offset: 0,
        duration: 0.24,
        gain: level * 0.35,
      });
      break;

    case 'pokeBusy':
      // Crisp startled "eep!"
      scheduleTone(ctx, {
        type: 'square',
        startHz: 520,
        endHz: 880,
        offset: 0,
        duration: 0.085,
        gain: level * 0.55,
      });
      break;

    case 'pokeIdle':
      // Playful caught-slacking boing ("bo-yo!")
      scheduleTone(ctx, {
        type: 'triangle',
        startHz: 330,
        endHz: 540,
        offset: 0,
        duration: 0.075,
        gain: level * 0.7,
      });
      scheduleTone(ctx, {
        type: 'triangle',
        startHz: 540,
        endHz: 390,
        offset: 0.075,
        duration: 0.09,
        gain: level * 0.65,
      });
      break;

    case 'petHeart':
      // Sweet tiny heart jingle (G5 -> B5)
      scheduleTone(ctx, {
        type: 'sine',
        startHz: 783.99,
        offset: 0,
        duration: 0.09,
        gain: level * 0.55,
      });
      scheduleTone(ctx, {
        type: 'sine',
        startHz: 987.77,
        offset: 0.07,
        duration: 0.13,
        gain: level * 0.6,
      });
      break;
  }
}

/** Play an 8-bit mood sound effect if mood visuals & mood sounds are enabled. */
export function playMoodSound(kind: MoodSoundKind): void {
  const settings = moodSettings();
  if (!settings.soundEnabled) return;
  if (kind !== 'petHeart' && !settings.enabled) return;

  const volume = officeSettings().sound.volume;
  if (volume <= 0) return;

  const now = Date.now();
  const prev = lastPlayedAt.get(kind) ?? 0;
  if (now - prev < MOOD_SOUND_COOLDOWN_MS) return;
  lastPlayedAt.set(kind, now);

  const level = MOOD_SOUND_BASE_VOLUME * (volume / SOUND_VOLUME_DEFAULT);
  void getSharedAudioContext().then((ctx) => {
    if (!ctx) return;
    try {
      synthesize(ctx, kind, level);
    } catch {
      // Audio playback may fail in headless/restricted contexts
    }
  });
}

/** Tests only: clear cooldown state. */
export function resetMoodSoundCooldownsForTests(): void {
  lastPlayedAt.clear();
}
