/**
 * Character mood, stress escalation, keyboard-smash, overheat steam, napping,
 * and poke-reaction state machine. Pure logic (no DOM / Web Audio calls):
 * callers receive the list of MoodSoundKind cues emitted this tick and play
 * them through `moodSound.ts`, keeping everything deterministic and Node-tested.
 */

import {
  CHARACTER_SITTING_OFFSET_PX,
  CODEX_ENTER_DURATION_SEC,
  CODEX_ENTER_FIRST_HOP_PX,
  CODEX_ENTER_SECOND_HOP_PX,
  MOOD_ANNOYED_EMOTE_MAX_SEC,
  MOOD_ANNOYED_EMOTE_MIN_SEC,
  MOOD_ANNOYED_SEC,
  MOOD_ANNOYED_TYPE_FACTOR,
  MOOD_EMOTE_DURATION_SEC,
  MOOD_EMOTE_POKE_DURATION_SEC,
  MOOD_EMOTE_RELIEF_DURATION_SEC,
  MOOD_EMOTE_TIRED_DURATION_SEC,
  MOOD_EXHAUSTED_EMOTE_MAX_SEC,
  MOOD_EXHAUSTED_EMOTE_MIN_SEC,
  MOOD_EXHAUSTED_SEC,
  MOOD_EXHAUSTED_TYPE_FACTOR,
  MOOD_MAX_PARTICLES,
  MOOD_NAP_EMOTE_MAX_SEC,
  MOOD_NAP_EMOTE_MIN_SEC,
  MOOD_NAP_IDLE_SEC,
  MOOD_NAP_WAIT_SEC,
  MOOD_OVERHEAT_CRITICAL_SHARE,
  MOOD_OVERHEAT_SHARE,
  MOOD_PARTICLE_COLORS,
  MOOD_POKE_COOLDOWN_SEC,
  MOOD_POKE_JUMP_SEC,
  MOOD_POKE_RAGE_COUNT,
  MOOD_POKE_RAGE_WINDOW_SEC,
  MOOD_SMASH_BREATH_SEC,
  MOOD_SMASH_COOLDOWN_MAX_SEC,
  MOOD_SMASH_COOLDOWN_MIN_SEC,
  MOOD_SMASH_DURATION_SEC,
  MOOD_SMASH_FRAME_DURATION_SEC,
  MOOD_SMASH_THRESHOLD_SEC,
  MOOD_STEAM_CRITICAL_INTERVAL_SEC,
  MOOD_STEAM_INTERVAL_SEC,
  MOOD_STEAM_SOUND_COOLDOWN_SEC,
  MOOD_STRAIN_DECAY_RATE,
  MOOD_STRAIN_MAX_SEC,
  SUBAGENT_CHEER_DURATION_SEC,
  SUBAGENT_CHEER_FIRST_HOP_PX,
  SUBAGENT_CHEER_SECOND_HOP_PX,
  TYPE_FRAME_DURATION_SEC,
} from '../../constants.js';
import { contextUsedShare } from '../contextGauge.js';
import type { MoodSoundKind } from '../moodSound.js';
import type {
  Character,
  CharacterMoodState,
  MoodEmoteKind,
  MoodLabelTone,
  MoodParticle,
  PlacedFurniture,
  Seat,
  WorkMoodStage,
} from '../types.js';
import { CharacterState, Direction } from '../types.js';

type Rand = () => number;

function between(min: number, max: number, rand: Rand): number {
  return min + rand() * (max - min);
}

/** Derive the work-strain mood stage from accumulated strain seconds. */
export function stageForStrain(workStrainSec: number): WorkMoodStage {
  if (workStrainSec >= MOOD_EXHAUSTED_SEC) return 'exhausted';
  if (workStrainSec >= MOOD_ANNOYED_SEC) return 'annoyed';
  return 'calm';
}

/** Fresh mood state for a newly spawned character. */
export function createCharacterMood(rand: Rand = Math.random): CharacterMoodState {
  return {
    workStrainSec: 0,
    peakStrainSec: 0,
    restSec: 0,
    stage: 'calm',
    ambientEmoteIn: between(MOOD_ANNOYED_EMOTE_MIN_SEC, MOOD_ANNOYED_EMOTE_MAX_SEC, rand),
    emote: null,
    emoteTimer: 0,
    emoteDuration: 0,
    smashTimer: 0,
    smashCooldown: 0,
    smashBreathTimer: 0,
    smashBurstClock: 0,
    pokeTimer: 0,
    pokeCooldown: 0,
    pokeRageCount: 0,
    pokeRageWindow: 0,
    steamTimer: MOOD_STEAM_INTERVAL_SEC,
    steamSoundCooldown: 0,
    wasOverheating: false,
    ambientParticleTimer: 3,
    phase: rand() * Math.PI * 2,
    particles: [],
  };
}

/** Clear all active mood visuals and reset counters (e.g. when toggled off). */
export function resetCharacterMood(mood: CharacterMoodState): void {
  mood.workStrainSec = 0;
  mood.peakStrainSec = 0;
  mood.restSec = 0;
  mood.stage = 'calm';
  mood.emote = null;
  mood.emoteTimer = 0;
  mood.emoteDuration = 0;
  mood.smashTimer = 0;
  mood.smashCooldown = 0;
  mood.smashBreathTimer = 0;
  mood.smashBurstClock = 0;
  mood.pokeTimer = 0;
  mood.pokeCooldown = 0;
  mood.pokeRageCount = 0;
  mood.pokeRageWindow = 0;
  mood.steamSoundCooldown = 0;
  mood.wasOverheating = false;
  mood.particles.length = 0;
}

function showEmote(mood: CharacterMoodState, kind: MoodEmoteKind, duration: number): void {
  mood.emote = kind;
  mood.emoteTimer = duration;
  mood.emoteDuration = duration;
}

function pushParticle(mood: CharacterMoodState, particle: MoodParticle): void {
  if (mood.particles.length >= MOOD_MAX_PARTICLES) {
    mood.particles.shift();
  }
  mood.particles.push(particle);
}

/** Anchor coordinates for particles emitted near a character's head or desk. */
function headAnchor(ch: Character): { x: number; y: number } {
  const sitting = ch.state === CharacterState.TYPE ? CHARACTER_SITTING_OFFSET_PX : 0;
  return { x: ch.x, y: ch.y + sitting - 18 };
}

function deskAnchor(ch: Character): { x: number; y: number } {
  const sitting = ch.state === CharacterState.TYPE ? CHARACTER_SITTING_OFFSET_PX : 0;
  let dx = 0;
  let dy = -6;
  if (ch.dir === Direction.UP) dy = -12;
  else if (ch.dir === Direction.DOWN) dy = -2;
  else if (ch.dir === Direction.LEFT) dx = -7;
  else if (ch.dir === Direction.RIGHT) dx = 7;
  return { x: ch.x + dx, y: ch.y + sitting + dy };
}

function emitAngerSparks(ch: Character, count: number, rand: Rand): void {
  const { x, y } = headAnchor(ch);
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI * (0.2 + rand() * 0.6);
    const speed = 14 + rand() * 14;
    pushParticle(ch.mood, {
      x: x + (rand() - 0.5) * 8,
      y: y - 2 + (rand() - 0.5) * 4,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      gravity: 12,
      color: rand() < 0.6 ? MOOD_PARTICLE_COLORS.sparkHot : MOOD_PARTICLE_COLORS.sparkGold,
      size: 1,
      life: 0.45 + rand() * 0.3,
      maxLife: 0.75,
      kind: 'spark',
    });
  }
}

function emitSweatDrops(ch: Character, count: number, rand: Rand): void {
  const { x, y } = headAnchor(ch);
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    pushParticle(ch.mood, {
      x: x + side * (5 + rand() * 2),
      y: y - 1 + rand() * 3,
      vx: side * (5 + rand() * 6),
      vy: -6 - rand() * 6,
      gravity: 48,
      color: rand() < 0.75 ? MOOD_PARTICLE_COLORS.sweat : MOOD_PARTICLE_COLORS.sweatHighlight,
      size: 1,
      life: 0.55 + rand() * 0.2,
      maxLife: 0.75,
      kind: 'sweat',
    });
  }
}

function emitSmashBurst(ch: Character, rand: Rand): void {
  const { x, y } = deskAnchor(ch);
  // Flying keycaps (2px / 1px light & dark squares arcing away from the desk)
  for (let i = 0; i < 3; i++) {
    const dir = rand() < 0.5 ? -1 : 1;
    pushParticle(ch.mood, {
      x: x + (rand() - 0.5) * 6,
      y: y + (rand() - 0.5) * 3,
      vx: dir * (14 + rand() * 22),
      vy: -(24 + rand() * 20),
      gravity: 95,
      color: rand() < 0.55 ? MOOD_PARTICLE_COLORS.keycapLight : MOOD_PARTICLE_COLORS.keycapDark,
      size: rand() < 0.6 ? 2 : 1,
      life: 0.55 + rand() * 0.3,
      maxLife: 0.85,
      kind: 'keycap',
    });
  }
  // Impact sparks
  for (let i = 0; i < 4; i++) {
    const angle = -Math.PI * (0.12 + rand() * 0.76);
    const speed = 18 + rand() * 22;
    const roll = rand();
    pushParticle(ch.mood, {
      x: x + (rand() - 0.5) * 5,
      y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      gravity: 35,
      color:
        roll < 0.45
          ? MOOD_PARTICLE_COLORS.sparkGold
          : roll < 0.8
            ? MOOD_PARTICLE_COLORS.sparkHot
            : MOOD_PARTICLE_COLORS.sparkWhite,
      size: 1,
      life: 0.3 + rand() * 0.22,
      maxLife: 0.52,
      kind: 'spark',
    });
  }
}

function emitSteamPuff(ch: Character, critical: boolean, rand: Rand): void {
  const { x, y } = headAnchor(ch);
  const count = critical ? 2 : 1;
  for (let i = 0; i < count; i++) {
    pushParticle(ch.mood, {
      x: x + (rand() - 0.5) * 6,
      y: y - 4,
      vx: (rand() - 0.5) * 5,
      vy: -(11 + rand() * 7),
      gravity: -2,
      color:
        critical && rand() < 0.5 ? MOOD_PARTICLE_COLORS.steamWarm : MOOD_PARTICLE_COLORS.steamLight,
      size: rand() < 0.65 ? 2 : 1,
      life: 0.9 + rand() * 0.4,
      maxLife: 1.3,
      kind: 'steam',
    });
  }
}

function emitReliefStars(ch: Character, rand: Rand): void {
  const { x, y } = headAnchor(ch);
  for (let i = 0; i < 5; i++) {
    const angle = -Math.PI * (0.15 + (i / 4) * 0.7);
    const speed = 10 + rand() * 10;
    pushParticle(ch.mood, {
      x: x + (rand() - 0.5) * 8,
      y: y - 2,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      gravity: 8,
      color: i % 2 === 0 ? MOOD_PARTICLE_COLORS.starGold : MOOD_PARTICLE_COLORS.starGreen,
      size: 1,
      life: 0.7 + rand() * 0.3,
      maxLife: 1.0,
      kind: 'star',
    });
  }
}

function emitZzzFloat(ch: Character, rand: Rand): void {
  const { x, y } = headAnchor(ch);
  pushParticle(ch.mood, {
    x: x + 4 + rand() * 3,
    y: y - 3,
    vx: 2.5 + rand() * 2,
    vy: -(7 + rand() * 3),
    gravity: 0,
    color: MOOD_PARTICLE_COLORS.zzzLight,
    size: 1,
    life: 1.5,
    maxLife: 1.5,
    kind: 'zzz',
  });
}

function emitCheerConfetti(ch: Character, rand: Rand): void {
  const { x, y } = headAnchor(ch);
  const palette = [
    MOOD_PARTICLE_COLORS.starGold,
    MOOD_PARTICLE_COLORS.starGreen,
    MOOD_PARTICLE_COLORS.confettiPink,
    MOOD_PARTICLE_COLORS.confettiSky,
  ];
  for (let i = 0; i < 8; i++) {
    const angle = -Math.PI * (0.12 + (i / 7) * 0.76);
    const speed = 16 + rand() * 14;
    pushParticle(ch.mood, {
      x: x + (rand() - 0.5) * 6,
      y: y - 2,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      gravity: 22,
      color: palette[i % palette.length],
      size: i % 3 === 0 ? 2 : 1,
      life: 0.75 + rand() * 0.25,
      maxLife: 1.0,
      kind: 'star',
    });
  }
}

/** Begin a sub-agent's celebratory cheer and double-hop before despawning. */
export function startSubagentCheer(ch: Character, rand: Rand = Math.random): MoodSoundKind[] {
  ch.cheerTimer = SUBAGENT_CHEER_DURATION_SEC;
  ch.bubbleType = null;
  ch.path = [];
  ch.moveProgress = 0;
  ch.state = CharacterState.IDLE;
  ch.dir = Direction.DOWN;
  ch.frame = 0;
  ch.frameTimer = 0;
  showEmote(ch.mood, 'relief', SUBAGENT_CHEER_DURATION_SEC);
  emitCheerConfetti(ch, rand);
  return ['cheer'];
}

/** Advance a cheering sub-agent's countdown, emote and confetti particles.
 *  Returns true once the cheer finishes and despawn should begin. */
export function tickSubagentCheer(ch: Character, dt: number): boolean {
  const { mood } = ch;
  if (mood.emoteTimer > 0) {
    mood.emoteTimer = Math.max(0, mood.emoteTimer - dt);
    if (mood.emoteTimer === 0) mood.emote = null;
  }
  for (let i = mood.particles.length - 1; i >= 0; i--) {
    const p = mood.particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      mood.particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += p.gravity * dt;
  }
  const next = Math.max(0, (ch.cheerTimer ?? 0) - dt);
  ch.cheerTimer = next;
  return next <= 0;
}

function emitEnterSparkles(ch: Character, rand: Rand): void {
  const { x, y } = headAnchor(ch);
  const palette = [
    MOOD_PARTICLE_COLORS.confettiSky,
    MOOD_PARTICLE_COLORS.starGreen,
    MOOD_PARTICLE_COLORS.starGold,
    MOOD_PARTICLE_COLORS.sparkWhite,
  ];
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const speed = 13 + rand() * 11;
    pushParticle(ch.mood, {
      x: x + Math.cos(angle) * 3,
      y: y + 6 + Math.sin(angle) * 2,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 6,
      gravity: 16,
      color: palette[i % palette.length],
      size: i % 2 === 0 ? 2 : 1,
      life: 0.55 + rand() * 0.2,
      maxLife: 0.75,
      kind: 'star',
    });
  }
}

/** Begin a Codex agent's lively entrance bounce & sparkle greeting after spawn. */
export function startCodexEnter(ch: Character, rand: Rand = Math.random): MoodSoundKind[] {
  ch.enterPending = false;
  ch.enterTimer = CODEX_ENTER_DURATION_SEC;
  ch.path = [];
  ch.moveProgress = 0;
  ch.state = CharacterState.IDLE;
  ch.dir = Direction.DOWN;
  ch.frame = 0;
  ch.frameTimer = 0;
  showEmote(ch.mood, 'relief', CODEX_ENTER_DURATION_SEC);
  emitEnterSparkles(ch, rand);
  return ['spawn'];
}

/** Advance a Codex agent's entrance bounce & sparkles. Returns true when complete. */
export function tickCodexEnter(ch: Character, dt: number): boolean {
  const { mood } = ch;
  if (mood.emoteTimer > 0) {
    mood.emoteTimer = Math.max(0, mood.emoteTimer - dt);
    if (mood.emoteTimer === 0) mood.emote = null;
  }
  for (let i = mood.particles.length - 1; i >= 0; i--) {
    const p = mood.particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      mood.particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += p.gravity * dt;
  }
  const next = Math.max(0, (ch.enterTimer ?? 0) - dt);
  ch.enterTimer = next;
  return next <= 0;
}

function startKeyboardSmash(ch: Character, rand: Rand, sounds: MoodSoundKind[]): void {
  const { mood } = ch;
  mood.smashTimer = MOOD_SMASH_DURATION_SEC;
  mood.smashBreathTimer = 0;
  mood.smashBurstClock = 0.05;
  mood.smashCooldown = between(MOOD_SMASH_COOLDOWN_MIN_SEC, MOOD_SMASH_COOLDOWN_MAX_SEC, rand);
  showEmote(mood, 'smash', MOOD_SMASH_DURATION_SEC + 0.15);
  emitSmashBurst(ch, rand);
  sounds.push('smash');
}

/** Whether a character is currently dozing off (idle rest or long wait). */
export function isDozingOff(ch: Character): boolean {
  if (ch.isSubagent || ch.isGreeter || ch.isActive) return false;
  const waiting = Boolean(ch.waitingAwaitingInput || ch.bubbleType === 'permission');
  const threshold = waiting ? MOOD_NAP_WAIT_SEC : MOOD_NAP_IDLE_SEC;
  return ch.mood.restSec >= threshold;
}

/** Whether a character's context window is in the overheat zone (>= 80%). */
export function isOverheating(ch: Character): boolean {
  if (ch.isSubagent || ch.isGreeter || ch.contextReported !== true) return false;
  const used = contextUsedShare(ch.contextTokens, ch.maxContextTokens);
  return used !== null && used >= MOOD_OVERHEAT_SHARE;
}

/** Advance a character's mood state machine by `dt` seconds.
 *  Returns any sound cues triggered during this tick. */
export function tickCharacterMood(
  ch: Character,
  dt: number,
  rand: Rand = Math.random,
): MoodSoundKind[] {
  const sounds: MoodSoundKind[] = [];
  if (ch.isGreeter || ch.spawnHeld || ch.matrixEffect !== null) return sounds;

  const { mood } = ch;
  mood.phase += dt;

  // Countdown timers
  if (mood.emoteTimer > 0) {
    mood.emoteTimer = Math.max(0, mood.emoteTimer - dt);
    if (mood.emoteTimer === 0) mood.emote = null;
  }
  if (mood.pokeTimer > 0) mood.pokeTimer = Math.max(0, mood.pokeTimer - dt);
  if (mood.pokeCooldown > 0) mood.pokeCooldown = Math.max(0, mood.pokeCooldown - dt);
  if (mood.pokeRageWindow > 0) {
    mood.pokeRageWindow = Math.max(0, mood.pokeRageWindow - dt);
    if (mood.pokeRageWindow === 0) mood.pokeRageCount = 0;
  }
  if (mood.smashCooldown > 0) mood.smashCooldown = Math.max(0, mood.smashCooldown - dt);
  if (mood.steamSoundCooldown > 0) {
    mood.steamSoundCooldown = Math.max(0, mood.steamSoundCooldown - dt);
  }

  // Advance pixel particles
  for (let i = mood.particles.length - 1; i >= 0; i--) {
    const p = mood.particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      mood.particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += p.gravity * dt;
  }

  // Active keyboard smash burst
  if (mood.smashTimer > 0) {
    mood.smashTimer = Math.max(0, mood.smashTimer - dt);
    mood.smashBurstClock -= dt;
    if (mood.smashBurstClock <= 0 && mood.smashTimer > 0.15) {
      emitSmashBurst(ch, rand);
      mood.smashBurstClock = 0.34;
    }
    if (mood.smashTimer === 0) {
      mood.smashBreathTimer = MOOD_SMASH_BREATH_SEC;
      showEmote(mood, 'sweat', MOOD_SMASH_BREATH_SEC);
      emitSweatDrops(ch, 2, rand);
    }
  } else if (mood.smashBreathTimer > 0) {
    mood.smashBreathTimer = Math.max(0, mood.smashBreathTimer - dt);
  }

  const onErrand = Boolean(ch.errands && ch.errands.length > 0);
  const activelyWorking = ch.isActive && ch.state === CharacterState.TYPE && !onErrand;

  if (activelyWorking) {
    mood.restSec = 0;
    if (mood.emote === 'zzz') {
      mood.emote = null;
      mood.emoteTimer = 0;
    }

    const prevStage = mood.stage;
    mood.workStrainSec = Math.min(MOOD_STRAIN_MAX_SEC, mood.workStrainSec + dt);
    if (mood.workStrainSec > mood.peakStrainSec) {
      mood.peakStrainSec = mood.workStrainSec;
    }
    const nextStage = stageForStrain(mood.workStrainSec);
    mood.stage = nextStage;

    // Stage escalation immediate feedback
    if (prevStage === 'calm' && nextStage === 'annoyed') {
      showEmote(mood, 'anger', MOOD_EMOTE_DURATION_SEC);
      emitAngerSparks(ch, 3, rand);
      sounds.push('anger');
      mood.ambientEmoteIn = between(MOOD_ANNOYED_EMOTE_MIN_SEC, MOOD_ANNOYED_EMOTE_MAX_SEC, rand);
      mood.ambientParticleTimer = 3.5;
    } else if (prevStage !== 'exhausted' && nextStage === 'exhausted') {
      showEmote(mood, 'tired', MOOD_EMOTE_TIRED_DURATION_SEC);
      emitSweatDrops(ch, 2, rand);
      sounds.push('tired');
      mood.ambientEmoteIn = between(
        MOOD_EXHAUSTED_EMOTE_MIN_SEC,
        MOOD_EXHAUSTED_EMOTE_MAX_SEC,
        rand,
      );
      mood.ambientParticleTimer = 4.0;
    }

    // Automatic keyboard smash when overworked long enough
    if (
      !ch.isSubagent &&
      mood.workStrainSec >= MOOD_SMASH_THRESHOLD_SEC &&
      mood.smashTimer <= 0 &&
      mood.smashBreathTimer <= 0 &&
      mood.smashCooldown <= 0
    ) {
      startKeyboardSmash(ch, rand, sounds);
    } else if (mood.smashTimer <= 0 && mood.smashBreathTimer <= 0 && mood.stage !== 'calm') {
      // Periodic ambient emote & subtle particles for annoyed / exhausted stages
      mood.ambientEmoteIn -= dt;
      if (mood.ambientEmoteIn <= 0 && mood.emote === null) {
        if (mood.stage === 'annoyed') {
          showEmote(mood, 'anger', MOOD_EMOTE_DURATION_SEC);
          emitAngerSparks(ch, 2, rand);
          sounds.push('anger');
          mood.ambientEmoteIn = between(
            MOOD_ANNOYED_EMOTE_MIN_SEC,
            MOOD_ANNOYED_EMOTE_MAX_SEC,
            rand,
          );
        } else {
          const kind: MoodEmoteKind = rand() < 0.55 ? 'tired' : 'sweat';
          showEmote(mood, kind, MOOD_EMOTE_TIRED_DURATION_SEC);
          emitSweatDrops(ch, 2, rand);
          sounds.push('tired');
          mood.ambientEmoteIn = between(
            MOOD_EXHAUSTED_EMOTE_MIN_SEC,
            MOOD_EXHAUSTED_EMOTE_MAX_SEC,
            rand,
          );
        }
      }

      mood.ambientParticleTimer -= dt;
      if (mood.ambientParticleTimer <= 0) {
        if (mood.stage === 'annoyed') {
          emitAngerSparks(ch, 1, rand);
          mood.ambientParticleTimer = between(3.0, 6.0, rand);
        } else {
          emitSweatDrops(ch, 1, rand);
          mood.ambientParticleTimer = between(4.0, 7.0, rand);
        }
      }
    }
  } else if (!ch.isActive) {
    // Cancel active smash if turn ended
    if (mood.smashTimer > 0) {
      mood.smashTimer = 0;
      mood.smashBreathTimer = 0;
    }

    // Work strain decays gradually during rest (so quick back-to-back tasks feel tiring)
    if (mood.workStrainSec > 0) {
      mood.workStrainSec = Math.max(0, mood.workStrainSec - dt * MOOD_STRAIN_DECAY_RATE);
      mood.stage = stageForStrain(mood.workStrainSec);
    }

    // Napping while resting still or waiting on user for a long stretch
    if (!ch.isSubagent && !onErrand) {
      const waitingOnUser = Boolean(ch.waitingAwaitingInput || ch.bubbleType === 'permission');
      const restingStill = ch.state !== CharacterState.WALK;
      if (waitingOnUser || restingStill) {
        const prevRest = mood.restSec;
        mood.restSec += dt;
        const threshold = waitingOnUser ? MOOD_NAP_WAIT_SEC : MOOD_NAP_IDLE_SEC;
        if (mood.restSec >= threshold) {
          if (prevRest < threshold) {
            showEmote(mood, 'zzz', MOOD_EMOTE_TIRED_DURATION_SEC);
            emitZzzFloat(ch, rand);
            sounds.push('zzz');
            mood.ambientEmoteIn = between(MOOD_NAP_EMOTE_MIN_SEC, MOOD_NAP_EMOTE_MAX_SEC, rand);
            mood.ambientParticleTimer = 2.6;
          } else {
            mood.ambientEmoteIn -= dt;
            if (mood.ambientEmoteIn <= 0 && mood.emote === null) {
              showEmote(mood, 'zzz', MOOD_EMOTE_TIRED_DURATION_SEC);
              sounds.push('zzz');
              mood.ambientEmoteIn = between(MOOD_NAP_EMOTE_MIN_SEC, MOOD_NAP_EMOTE_MAX_SEC, rand);
            }
            mood.ambientParticleTimer -= dt;
            if (mood.ambientParticleTimer <= 0) {
              emitZzzFloat(ch, rand);
              mood.ambientParticleTimer = between(2.4, 3.6, rand);
            }
          }
        }
      } else {
        // Walking around shakes off drowsiness slowly
        mood.restSec = Math.max(0, mood.restSec - dt * 0.5);
      }
    }
  }

  // Context window overheat steam (>= 80% used)
  if (!ch.isSubagent && ch.contextReported === true) {
    const used = contextUsedShare(ch.contextTokens, ch.maxContextTokens);
    if (used !== null && used >= MOOD_OVERHEAT_SHARE) {
      const critical = used >= MOOD_OVERHEAT_CRITICAL_SHARE;
      if (!mood.wasOverheating && mood.steamSoundCooldown <= 0) {
        sounds.push('steam');
        mood.steamSoundCooldown = MOOD_STEAM_SOUND_COOLDOWN_SEC;
      }
      mood.wasOverheating = true;
      mood.steamTimer -= dt;
      if (mood.steamTimer <= 0) {
        emitSteamPuff(ch, critical, rand);
        mood.steamTimer = critical ? MOOD_STEAM_CRITICAL_INTERVAL_SEC : MOOD_STEAM_INTERVAL_SEC;
      }
    } else {
      mood.wasOverheating = false;
    }
  } else {
    mood.wasOverheating = false;
  }

  return sounds;
}

/** Called when an agent finishes its active turn. If it worked hard (reached annoyed+),
 *  celebrate with a visible sigh-of-relief sparkle emote & chime. */
export function onCharacterTurnEnded(ch: Character, rand: Rand = Math.random): MoodSoundKind[] {
  const sounds: MoodSoundKind[] = [];
  if (ch.isGreeter || ch.isSubagent) return sounds;
  const { mood } = ch;
  mood.smashTimer = 0;
  mood.smashBreathTimer = 0;
  if (mood.peakStrainSec >= MOOD_ANNOYED_SEC) {
    showEmote(mood, 'relief', MOOD_EMOTE_RELIEF_DURATION_SEC);
    emitReliefStars(ch, rand);
    sounds.push('relief');
  }
  mood.peakStrainSec = 0;
  return sounds;
}

/** Called when the user clicks/pokes a character in the office.
 *  - Active character: startled `!` (or `💢` if stressed); 3 rapid pokes trigger an
 *    instant keyboard smash!
 *  - Idle / napping character: caught slacking `shy` emote & wakes up from Zzz. */
export function pokeCharacterMood(ch: Character, rand: Rand = Math.random): MoodSoundKind[] {
  const sounds: MoodSoundKind[] = [];
  if (ch.isGreeter || ch.spawnHeld || ch.matrixEffect !== null) return sounds;
  const { mood } = ch;

  // Rapid-poke rage counter runs even during normal poke cooldown so 3 quick clicks work
  if (ch.isActive && !ch.isSubagent && ch.state === CharacterState.TYPE && mood.smashTimer <= 0) {
    mood.pokeRageWindow = MOOD_POKE_RAGE_WINDOW_SEC;
    mood.pokeRageCount += 1;
    if (mood.pokeRageCount >= MOOD_POKE_RAGE_COUNT) {
      mood.pokeRageCount = 0;
      mood.pokeRageWindow = 0;
      mood.pokeTimer = MOOD_POKE_JUMP_SEC;
      mood.pokeCooldown = MOOD_POKE_COOLDOWN_SEC;
      startKeyboardSmash(ch, rand, sounds);
      return sounds;
    }
  }

  if (mood.pokeCooldown > 0) return sounds;
  mood.pokeCooldown = MOOD_POKE_COOLDOWN_SEC;
  mood.pokeTimer = MOOD_POKE_JUMP_SEC;

  if (ch.isActive) {
    if (mood.stage !== 'calm') {
      showEmote(mood, 'anger', MOOD_EMOTE_POKE_DURATION_SEC);
      emitAngerSparks(ch, 3, rand);
      sounds.push('anger');
    } else {
      showEmote(mood, 'startled', MOOD_EMOTE_POKE_DURATION_SEC);
      emitAngerSparks(ch, 2, rand);
      sounds.push('pokeBusy');
    }
  } else {
    // Caught slacking / woken from nap!
    mood.restSec = 0;
    showEmote(mood, 'shy', MOOD_EMOTE_POKE_DURATION_SEC);
    emitSweatDrops(ch, 2, rand);
    sounds.push('pokeIdle');
  }

  return sounds;
}

/** Typing animation frame duration adjusted for the character's current mood. */
export function typingFrameDuration(ch: Character, moodsEnabled: boolean): number {
  if (!moodsEnabled) return TYPE_FRAME_DURATION_SEC;
  if (ch.mood.smashTimer > 0) return MOOD_SMASH_FRAME_DURATION_SEC;
  if (ch.mood.stage === 'annoyed') return TYPE_FRAME_DURATION_SEC * MOOD_ANNOYED_TYPE_FACTOR;
  if (ch.mood.stage === 'exhausted') return TYPE_FRAME_DURATION_SEC * MOOD_EXHAUSTED_TYPE_FACTOR;
  return TYPE_FRAME_DURATION_SEC;
}

/** Sprite-pixel offset applied to a character when drawing (smash slam, poke hop,
 *  frustrated micro-jitter, exhausted slump). Returns 0,0 under reduced motion. */
export function characterMoodOffset(
  ch: Character,
  moodsEnabled: boolean,
  reducedMotion = false,
): { dx: number; dy: number } {
  if (!moodsEnabled || reducedMotion || ch.isGreeter || ch.matrixEffect !== null) {
    return { dx: 0, dy: 0 };
  }
  const { mood } = ch;
  let dx = 0;
  let dy = 0;

  if (ch.cheerTimer && ch.cheerTimer > 0) {
    // Celebratory double hop before despawn (first bounce higher than second)
    const progress = 1 - ch.cheerTimer / SUBAGENT_CHEER_DURATION_SEC;
    const peak = progress < 0.5 ? SUBAGENT_CHEER_FIRST_HOP_PX : SUBAGENT_CHEER_SECOND_HOP_PX;
    dy = -Math.round(Math.abs(Math.sin(progress * Math.PI * 2)) * peak);
  } else if (ch.enterTimer && ch.enterTimer > 0) {
    // Lively landing double hop after teleporting in
    const progress = 1 - ch.enterTimer / CODEX_ENTER_DURATION_SEC;
    const peak = progress < 0.5 ? CODEX_ENTER_FIRST_HOP_PX : CODEX_ENTER_SECOND_HOP_PX;
    dy = -Math.round(Math.abs(Math.sin(progress * Math.PI * 2)) * peak);
  } else if (mood.smashTimer > 0) {
    // Rapid keyboard slam rhythm (~14 Hz)
    const step = Math.floor(mood.smashTimer * 18) % 4;
    dx = step === 0 ? -1 : step === 2 ? 1 : 0;
    dy = step === 1 ? -2 : step === 3 ? 1 : 0;
  } else if (mood.pokeTimer > 0) {
    // Quick startled hop up (-2px peak) and back down
    const progress = 1 - mood.pokeTimer / MOOD_POKE_JUMP_SEC;
    dy = -Math.round(Math.sin(progress * Math.PI) * 2);
  } else if (ch.isActive && ch.state === CharacterState.TYPE && mood.smashBreathTimer <= 0) {
    if (mood.stage === 'annoyed') {
      // Brief irritated tremble every ~4 seconds
      const cycle = mood.phase % 4.0;
      if (cycle < 0.28) {
        dx = Math.floor(cycle * 36) % 2 === 0 ? -1 : 1;
      }
    } else if (mood.stage === 'exhausted') {
      // Heavy slow sigh droop (0 / +1px)
      dy = Math.sin(mood.phase * 1.4) > 0.65 ? 1 : 0;
    }
  }

  return { dx, dy };
}

/** Compute shake offsets (sprite pixels) for workstation furniture (PC + desk)
 *  currently being smashed by a seated character. */
export function shakingFurnitureOffsets(
  characters: Iterable<Character>,
  seats: ReadonlyMap<string, Seat>,
  seatWorkstations: ReadonlyMap<string, string>,
  placedFurniture: readonly PlacedFurniture[],
  moodsEnabled: boolean,
  reducedMotion = false,
): Map<string, { dx: number; dy: number }> {
  const result = new Map<string, { dx: number; dy: number }>();
  if (!moodsEnabled || reducedMotion) return result;

  for (const ch of characters) {
    if (ch.mood.smashTimer <= 0 || !ch.seatId) continue;
    const step = Math.floor(ch.mood.smashTimer * 18) % 4;
    const dx = step === 0 ? 1 : step === 2 ? -1 : 0;
    const dy = step === 3 ? 1 : 0;
    if (dx === 0 && dy === 0) continue;

    const wsUid = seatWorkstations.get(ch.seatId);
    if (wsUid) {
      result.set(wsUid, { dx, dy });
      const ws = placedFurniture.find((f) => f.uid === wsUid);
      if (ws) {
        // Also shake the desk sitting under / on the same tile as the workstation
        for (const item of placedFurniture) {
          if (item.uid !== wsUid && item.col === ws.col && item.row === ws.row) {
            result.set(item.uid, { dx, dy });
          }
        }
      }
      continue;
    }

    // Fallback: shake furniture directly in front of the seat when there is no PC
    const seat = seats.get(ch.seatId);
    if (!seat) continue;
    const targetCol =
      seat.seatCol +
      (seat.facingDir === Direction.RIGHT ? 1 : seat.facingDir === Direction.LEFT ? -1 : 0);
    const targetRow =
      seat.seatRow +
      (seat.facingDir === Direction.DOWN ? 1 : seat.facingDir === Direction.UP ? -1 : 0);
    for (const item of placedFurniture) {
      if (item.col === targetCol && item.row === targetRow) {
        result.set(item.uid, { dx, dy });
      }
    }
  }

  return result;
}

/** Short mood descriptor shown on a hovered/selected agent label, or null when calm. */
export function moodLabelTagOf(
  ch: Character,
  moodsEnabled: boolean,
): { text: string; tone: MoodLabelTone } | null {
  if (!moodsEnabled || ch.isGreeter || ch.isSubagent) return null;
  const { mood } = ch;
  if (mood.smashTimer > 0) return { text: 'Smashing keyboard!', tone: 'smash' };
  if (mood.smashBreathTimer > 0) return { text: 'Catching breath...', tone: 'tired' };
  if (ch.contextReported === true) {
    const used = contextUsedShare(ch.contextTokens, ch.maxContextTokens);
    if (used !== null && used >= MOOD_OVERHEAT_CRITICAL_SHARE) {
      return { text: 'Overheating!', tone: 'steam' };
    }
  }
  if (ch.isActive && mood.stage === 'exhausted') return { text: 'Exhausted', tone: 'tired' };
  if (ch.isActive && mood.stage === 'annoyed') return { text: 'Frustrated', tone: 'anger' };
  if (isOverheating(ch)) return { text: 'Running hot', tone: 'steam' };
  if (isDozingOff(ch)) return { text: 'Dozing off...', tone: 'nap' };
  if (mood.emote === 'relief') return { text: 'Phew!', tone: 'relief' };
  return null;
}

/** Pixel coordinates of the floating comic mood badge (world sprite px). */
export function moodBadgeWorldPos(
  ch: Character,
  spriteW: number,
  spriteH: number,
  badgeOffsetX: number,
  badgeOffsetY: number,
  smashOffsetY: number,
): { x: number; y: number } {
  const sitting = ch.state === CharacterState.TYPE ? CHARACTER_SITTING_OFFSET_PX : 0;
  const isSmash = ch.mood.emote === 'smash';
  if (isSmash) {
    // Centered right over the head with lively tremor
    const jitterX = Math.floor(ch.mood.phase * 28) % 2 === 0 ? -1 : 1;
    return {
      x: ch.x - spriteW / 2 + jitterX,
      y: ch.y + sitting - smashOffsetY - spriteH / 2,
    };
  }
  // Comic-style placement at the character's upper-right temple (clear of centered labels & speech bubbles)
  const bob = Math.round(Math.sin(ch.mood.phase * 4.2));
  const extraShift = ch.bubbleType !== null ? 3 : 0;
  return {
    x: ch.x + badgeOffsetX + extraShift - spriteW / 2,
    y: ch.y + sitting - badgeOffsetY - spriteH / 2 + bob,
  };
}
