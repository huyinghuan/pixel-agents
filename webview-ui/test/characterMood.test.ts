/**
 * Unit tests for character moods, work-strain escalation, keyboard smash,
 * overheat steam, napping, poke reactions, pixel sprites, and mood settings.
 */

import assert from 'node:assert/strict';

import { beforeEach, describe, expect, it } from 'vitest';

import {
  CODEX_ENTER_DURATION_SEC,
  MOOD_ANNOYED_SEC,
  MOOD_ANNOYED_TYPE_FACTOR,
  MOOD_EXHAUSTED_SEC,
  MOOD_EXHAUSTED_TYPE_FACTOR,
  MOOD_NAP_IDLE_SEC,
  MOOD_NAP_WAIT_SEC,
  MOOD_OVERHEAT_CRITICAL_SHARE,
  MOOD_OVERHEAT_SHARE,
  MOOD_POKE_RAGE_COUNT,
  MOOD_SMASH_BREATH_SEC,
  MOOD_SMASH_DURATION_SEC,
  MOOD_SMASH_FRAME_DURATION_SEC,
  MOOD_SMASH_THRESHOLD_SEC,
  MOOD_STRAIN_DECAY_RATE,
  SUBAGENT_CHEER_DURATION_SEC,
  TYPE_FRAME_DURATION_SEC,
} from '../src/constants.js';
import {
  characterMoodOffset,
  createCharacterMood,
  isDozingOff,
  isOverheating,
  moodLabelTagOf,
  onCharacterTurnEnded,
  pokeCharacterMood,
  resetCharacterMood,
  shakingFurnitureOffsets,
  stageForStrain,
  startCodexEnter,
  startSubagentCheer,
  tickCharacterMood,
  tickCodexEnter,
  tickSubagentCheer,
  typingFrameDuration,
} from '../src/office/engine/characterMood.js';
import { createCharacter, getCharacterSprite } from '../src/office/engine/characters.js';
import { OfficeState } from '../src/office/engine/officeState.js';
import {
  moodSettings,
  resetMoodSettingsForTests,
  setMoodsEnabled,
  setMoodSoundsEnabled,
} from '../src/office/moodSettings.js';
import { playMoodSound, resetMoodSoundCooldownsForTests } from '../src/office/moodSound.js';
import { getMoodEmoteSprite } from '../src/office/sprites/moodSprites.js';
import { getCharacterSprites } from '../src/office/sprites/spriteData.js';
import type { Character, MoodEmoteKind, PlacedFurniture, Seat } from '../src/office/types.js';
import { CharacterState, Direction } from '../src/office/types.js';

/** Deterministic PRNG (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeWorkingChar(id = 1, seatId: string | null = 'chair-1'): Character {
  const ch = createCharacter(id, 0, seatId, {
    uid: seatId ?? 'chair-1',
    seatCol: 3,
    seatRow: 3,
    facingDir: Direction.UP,
    assigned: true,
  });
  ch.isActive = true;
  ch.state = CharacterState.TYPE;
  return ch;
}

/** Advance mood ticks in 0.5 s steps and collect all emitted sound cues. */
function advance(ch: Character, totalSec: number, rand: () => number, step = 0.5) {
  const sounds: string[] = [];
  let left = totalSec;
  while (left > 1e-9) {
    const dt = Math.min(step, left);
    sounds.push(...tickCharacterMood(ch, dt, rand));
    left -= dt;
  }
  return sounds;
}

beforeEach(() => {
  resetMoodSettingsForTests();
  resetMoodSoundCooldownsForTests();
});

describe('moodSettings', () => {
  it('defaults both character moods and mood sounds to enabled', () => {
    expect(moodSettings()).toEqual({ enabled: true, soundEnabled: true });
  });

  it('toggles visuals and sound effects independently', () => {
    setMoodSoundsEnabled(false);
    expect(moodSettings()).toEqual({ enabled: true, soundEnabled: false });

    setMoodsEnabled(false);
    expect(moodSettings()).toEqual({ enabled: false, soundEnabled: false });

    setMoodsEnabled(true);
    expect(moodSettings()).toEqual({ enabled: true, soundEnabled: false });
  });

  it('silences playMoodSound safely when mood sounds are disabled or in headless Node', () => {
    setMoodSoundsEnabled(false);
    expect(() => playMoodSound('smash')).not.toThrow();
    expect(() => playMoodSound('petHeart')).not.toThrow();

    setMoodSoundsEnabled(true);
    expect(() => playMoodSound('anger')).not.toThrow();
    expect(() => playMoodSound('anger')).not.toThrow();
  });
});

describe('work-strain mood progression and keyboard smash', () => {
  it('escalates calm -> annoyed -> exhausted -> keyboard smash -> breath pause', () => {
    const rand = seeded(42);
    const ch = makeWorkingChar();

    expect(ch.mood.stage).toBe('calm');
    expect(stageForStrain(MOOD_ANNOYED_SEC - 1)).toBe('calm');

    // Reach annoyed stage (2 min)
    const soundsAnnoyed = advance(ch, MOOD_ANNOYED_SEC + 0.5, rand);
    expect(ch.mood.stage).toBe('annoyed');
    expect(ch.mood.emote).toBe('anger');
    expect(soundsAnnoyed).toContain('anger');
    expect(typingFrameDuration(ch, true)).toBeCloseTo(
      TYPE_FRAME_DURATION_SEC * MOOD_ANNOYED_TYPE_FACTOR,
    );
    expect(moodLabelTagOf(ch, true)).toEqual({ text: 'Frustrated', tone: 'anger' });

    // Reach exhausted stage (5 min)
    const soundsExhausted = advance(ch, MOOD_EXHAUSTED_SEC - MOOD_ANNOYED_SEC, rand);
    expect(ch.mood.stage).toBe('exhausted');
    expect(soundsExhausted).toContain('tired');
    expect(typingFrameDuration(ch, true)).toBeCloseTo(
      TYPE_FRAME_DURATION_SEC * MOOD_EXHAUSTED_TYPE_FACTOR,
    );
    expect(moodLabelTagOf(ch, true)).toEqual({ text: 'Exhausted', tone: 'tired' });

    // Reach keyboard smash threshold (8 min)
    const soundsSmash = advance(ch, MOOD_SMASH_THRESHOLD_SEC - MOOD_EXHAUSTED_SEC, rand);
    expect(soundsSmash).toContain('smash');
    expect(ch.mood.smashTimer).toBeGreaterThan(0);
    expect(ch.mood.emote).toBe('smash');
    expect(ch.mood.particles.some((p) => p.kind === 'keycap')).toBe(true);
    expect(typingFrameDuration(ch, true)).toBe(MOOD_SMASH_FRAME_DURATION_SEC);
    expect(moodLabelTagOf(ch, true)).toEqual({ text: 'Smashing keyboard!', tone: 'smash' });

    // Smashing overrides reading pose with typing frames
    ch.currentTool = 'Read';
    const sprites = getCharacterSprites(0);
    expect(getCharacterSprite(ch, sprites)).toBe(sprites.typing[ch.dir][ch.frame % 2]);

    // Finish smash -> brief panting pause with sweat emote
    advance(ch, MOOD_SMASH_DURATION_SEC + 0.1, rand, 0.1);
    expect(ch.mood.smashTimer).toBe(0);
    expect(ch.mood.smashBreathTimer).toBeGreaterThan(0);
    expect(ch.mood.emote).toBe('sweat');
    expect(getCharacterSprite(ch, sprites)).toBe(sprites.seated[ch.dir]);
    expect(moodLabelTagOf(ch, true)).toEqual({ text: 'Catching breath...', tone: 'tired' });

    // Finish breath pause -> resumes work and smash stays on cooldown
    advance(ch, MOOD_SMASH_BREATH_SEC + 0.1, rand, 0.1);
    expect(ch.mood.smashBreathTimer).toBe(0);
    expect(ch.mood.smashCooldown).toBeGreaterThan(0);
  });

  it('decays strain gradually during rest and triggers relief after hard work', () => {
    const rand = seeded(7);
    const ch = makeWorkingChar();

    advance(ch, MOOD_ANNOYED_SEC + 10, rand);
    expect(ch.mood.stage).toBe('annoyed');
    const strainAtEnd = ch.mood.workStrainSec;

    // Turn ends -> relief emote, sparkles, sound
    ch.isActive = false;
    const reliefSounds = onCharacterTurnEnded(ch, rand);
    expect(reliefSounds).toEqual(['relief']);
    expect(ch.mood.emote).toBe('relief');
    expect(ch.mood.particles.some((p) => p.kind === 'star')).toBe(true);
    expect(moodLabelTagOf(ch, true)).toEqual({ text: 'Phew!', tone: 'relief' });

    // 10s of rest does NOT zero out strain; decays at MOOD_STRAIN_DECAY_RATE
    advance(ch, 10, rand);
    expect(ch.mood.workStrainSec).toBeCloseTo(strainAtEnd - 10 * MOOD_STRAIN_DECAY_RATE, 2);
    expect(ch.mood.workStrainSec).toBeGreaterThan(0);
  });

  it('does not trigger relief after a brief calm task', () => {
    const rand = seeded(9);
    const ch = makeWorkingChar();
    advance(ch, 20, rand);
    ch.isActive = false;
    const sounds = onCharacterTurnEnded(ch, rand);
    expect(sounds).toEqual([]);
    expect(ch.mood.emote).toBeNull();
  });

  it('shakes the character and paired workstation + desk during a smash, respecting reduced motion', () => {
    const ch = makeWorkingChar(1, 'seat-1');
    ch.mood.smashTimer = 1.05; // produces non-zero step

    const offset = characterMoodOffset(ch, true, false);
    expect(offset.dx !== 0 || offset.dy !== 0).toBe(true);
    expect(characterMoodOffset(ch, true, true)).toEqual({ dx: 0, dy: 0 });
    expect(characterMoodOffset(ch, false, false)).toEqual({ dx: 0, dy: 0 });

    const seats = new Map<string, Seat>([
      [
        'seat-1',
        { uid: 'seat-1', seatCol: 3, seatRow: 3, facingDir: Direction.UP, assigned: true },
      ],
    ]);
    const seatWorkstations = new Map<string, string>([['seat-1', 'pc-1']]);
    const placed: PlacedFurniture[] = [
      { uid: 'desk-1', type: 'DESK_FRONT', col: 3, row: 2 },
      { uid: 'pc-1', type: 'PC_FRONT_OFF', col: 3, row: 2 },
      { uid: 'plant-1', type: 'PLANT', col: 8, row: 8 },
    ];

    // Find a timer value where furniture shake is non-zero
    ch.mood.smashTimer = 1.0; // floor(18) % 4 = 2 -> dx = -1
    const shakes = shakingFurnitureOffsets([ch], seats, seatWorkstations, placed, true, false);
    expect(shakes.has('pc-1')).toBe(true);
    expect(shakes.has('desk-1')).toBe(true);
    expect(shakes.has('plant-1')).toBe(false);
    expect(shakingFurnitureOffsets([ch], seats, seatWorkstations, placed, true, true).size).toBe(0);
    expect(shakingFurnitureOffsets([ch], seats, seatWorkstations, placed, false, false).size).toBe(
      0,
    );
  });
});

describe('easter eggs: overheat steam, napping, and pokes', () => {
  it('emits overheat steam particles and a steam cue when context >= 80%', () => {
    const rand = seeded(21);
    const ch = makeWorkingChar();
    ch.contextReported = true;
    ch.maxContextTokens = 100_000;
    ch.contextTokens = Math.round(100_000 * MOOD_OVERHEAT_SHARE);

    expect(isOverheating(ch)).toBe(true);
    const sounds = advance(ch, 1.5, rand, 0.25);
    expect(sounds).toContain('steam');
    expect(ch.mood.particles.some((p) => p.kind === 'steam')).toBe(true);
    expect(moodLabelTagOf(ch, true)).toEqual({ text: 'Running hot', tone: 'steam' });

    ch.contextTokens = Math.round(100_000 * MOOD_OVERHEAT_CRITICAL_SHARE);
    expect(moodLabelTagOf(ch, true)).toEqual({ text: 'Overheating!', tone: 'steam' });
  });

  it('dozes off with Zzz after prolonged idle rest or long user wait', () => {
    const rand = seeded(33);
    const ch = makeWorkingChar();
    ch.isActive = false;
    ch.state = CharacterState.IDLE;

    const sounds = advance(ch, MOOD_NAP_IDLE_SEC + 1, rand);
    expect(isDozingOff(ch)).toBe(true);
    expect(ch.mood.emote).toBe('zzz');
    expect(sounds).toContain('zzz');
    expect(moodLabelTagOf(ch, true)).toEqual({ text: 'Dozing off...', tone: 'nap' });

    // Waiting for user input uses MOOD_NAP_WAIT_SEC
    const waiter = makeWorkingChar(2);
    waiter.isActive = false;
    waiter.waitingAwaitingInput = true;
    advance(waiter, MOOD_NAP_IDLE_SEC + 1, rand);
    expect(isDozingOff(waiter)).toBe(false);
    advance(waiter, MOOD_NAP_WAIT_SEC - MOOD_NAP_IDLE_SEC + 1, rand);
    expect(isDozingOff(waiter)).toBe(true);
  });

  it('reacts to pokes differently when busy vs slacking, and 3 rapid pokes trigger a smash', () => {
    const rand = seeded(55);
    const idle = makeWorkingChar(1);
    idle.isActive = false;
    idle.mood.restSec = MOOD_NAP_IDLE_SEC + 10;
    const idleSounds = pokeCharacterMood(idle, rand);
    expect(idleSounds).toEqual(['pokeIdle']);
    expect(idle.mood.emote).toBe('shy');
    expect(idle.mood.restSec).toBe(0);

    const busy = makeWorkingChar(2);
    const first = pokeCharacterMood(busy, rand);
    expect(first).toEqual(['pokeBusy']);
    expect(busy.mood.emote).toBe('startled');

    // Rapid follow-up pokes up to MOOD_POKE_RAGE_COUNT trigger an instant keyboard smash
    let lastSounds: string[] = [];
    for (let i = 1; i < MOOD_POKE_RAGE_COUNT; i++) {
      lastSounds = pokeCharacterMood(busy, rand);
    }
    expect(lastSounds).toEqual(['smash']);
    expect(busy.mood.smashTimer).toBeGreaterThan(0);
    expect(busy.mood.emote).toBe('smash');
  });

  it('clears all mood state immediately when Character Moods is turned off', () => {
    const os = new OfficeState();
    os.addAgent(1, 0, 0, undefined, true);
    const ch = os.characters.get(1)!;
    ch.isActive = true;
    ch.state = CharacterState.TYPE;
    ch.mood = createCharacterMood(seeded(1));
    ch.mood.workStrainSec = MOOD_EXHAUSTED_SEC + 20;
    ch.mood.stage = 'exhausted';
    ch.mood.emote = 'tired';
    ch.mood.emoteTimer = 2;

    setMoodsEnabled(false);
    os.update(0.05);
    expect(ch.mood.stage).toBe('calm');
    expect(ch.mood.emote).toBeNull();
    expect(ch.mood.workStrainSec).toBe(0);
    expect(ch.mood.particles).toHaveLength(0);

    // resetCharacterMood clears any stray values too
    ch.mood.smashTimer = 1;
    resetCharacterMood(ch.mood);
    expect(ch.mood.smashTimer).toBe(0);
  });
});

describe('mood pixel sprites', () => {
  it('resolves every mood emote sprite into a rectangular grid of valid pixel colors', () => {
    const kinds: MoodEmoteKind[] = [
      'anger',
      'sweat',
      'tired',
      'smash',
      'relief',
      'zzz',
      'startled',
      'shy',
    ];
    for (const kind of kinds) {
      const sprite = getMoodEmoteSprite(kind);
      assert.ok(sprite.length > 0, `${kind} has rows`);
      const width = sprite[0].length;
      assert.ok(width > 0, `${kind} has width`);
      let litPixels = 0;
      for (const row of sprite) {
        assert.equal(row.length, width, `${kind} rows match width`);
        for (const px of row) {
          if (px !== '') {
            assert.match(px, /^#[0-9A-Fa-f]{6}$/, `${kind} valid hex ${px}`);
            litPixels++;
          }
        }
      }
      assert.ok(litPixels > 5, `${kind} draws visible pixels`);
    }
  });
});

describe('sub-agent completion cheer and jump', () => {
  it('starts a double-hop cheer with confetti and transitions to despawn when done', () => {
    const ch = makeWorkingChar(-1, null);
    ch.isSubagent = true;
    const cues = startSubagentCheer(ch, () => 0.5);

    expect(cues).toEqual(['cheer']);
    expect(ch.cheerTimer).toBe(SUBAGENT_CHEER_DURATION_SEC);
    expect(ch.state).toBe(CharacterState.IDLE);
    expect(ch.dir).toBe(Direction.DOWN);
    expect(ch.mood.emote).toBe('relief');
    expect(ch.mood.particles.length).toBe(8);

    // At peak of first hop (progress = 0.25) character jumps upward (negative dy)
    ch.cheerTimer = SUBAGENT_CHEER_DURATION_SEC * 0.75;
    expect(characterMoodOffset(ch, true, false).dy).toBeLessThan(0);
    // Respects reduced motion
    expect(characterMoodOffset(ch, true, true)).toEqual({ dx: 0, dy: 0 });

    // Ticking past duration finishes cheer
    expect(tickSubagentCheer(ch, SUBAGENT_CHEER_DURATION_SEC)).toBe(true);
    expect(ch.cheerTimer).toBe(0);
  });

  it('cheers before starting matrix despawn when removeSubagent is called', () => {
    resetMoodSettingsForTests();
    const os = new OfficeState();
    os.addAgent(1);
    const subId = os.addSubagent(1, 'tool-1');
    expect(subId).not.toBeNull();
    const sub = os.characters.get(subId!)!;
    // Finish spawn effect so cheer is visibly active
    sub.matrixEffect = null;

    os.removeSubagent(1, 'tool-1');
    expect(sub.cheerTimer).toBeGreaterThan(0);
    expect(sub.matrixEffect).toBeNull();

    // Advance past cheer duration -> matrix despawn starts automatically
    os.update(0.1);
    expect(sub.matrixEffect).toBeNull();
    for (let i = 0; i < 12; i++) os.update(0.1);
    expect(sub.matrixEffect).toBe('despawn');
  });

  it('plays an entrance bounce and sparkle burst when a Codex agent joins', () => {
    resetMoodSettingsForTests();
    const os = new OfficeState();
    os.addJoiningAgent(1, undefined, undefined, undefined, 'repo', 'Codex');
    const ch = os.characters.get(1)!;
    expect(ch.enterPending).toBe(true);
    expect(ch.matrixEffect).toBe('spawn');

    // Finish matrix spawn -> entrance greeting starts automatically
    for (let i = 0; i < 6; i++) os.update(0.1);
    expect(ch.enterPending).toBe(false);
    expect(ch.enterTimer).toBeGreaterThan(0);
    expect(ch.dir).toBe(Direction.DOWN);
    expect(ch.mood.emote).toBe('relief');
    expect(ch.mood.particles.length).toBeGreaterThan(0);

    // At peak of first hop -> negative dy offset; reduced motion -> 0
    ch.enterTimer = CODEX_ENTER_DURATION_SEC * 0.75;
    expect(characterMoodOffset(ch, true, false).dy).toBeLessThan(0);
    expect(characterMoodOffset(ch, true, true)).toEqual({ dx: 0, dy: 0 });

    // Direct helper check
    const direct = makeWorkingChar(2, null);
    expect(startCodexEnter(direct, () => 0.5)).toEqual(['spawn']);
    expect(tickCodexEnter(direct, CODEX_ENTER_DURATION_SEC)).toBe(true);
    expect(direct.enterTimer).toBe(0);
  });
});
