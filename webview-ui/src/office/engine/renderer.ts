import type { ColorValue } from '../../components/ui/types.js';
import {
  AREA_ACTIVE_ALPHA_MULTIPLIER,
  AREA_LABEL_ALPHA,
  AREA_LABEL_FALLBACK_COLOR,
  AREA_LABEL_FONT_SIZE_PX,
  AREA_LABEL_MIN_FONT_SIZE_PX,
  AREA_LABEL_SHADOW_ALPHA,
  AREA_LABEL_SHADOW_COLOR,
  AREA_OVERLAY_ALPHA,
  BUBBLE_FADE_DURATION_SEC,
  CARPET_DEFAULT_ACCENT_COLOR,
  CARPET_DEFAULT_COLOR,
  CHARACTER_SITTING_OFFSET_PX,
  CHARACTER_Z_SORT_OFFSET,
  FALLBACK_FLOOR_COLOR,
  FURNITURE_HOVER_OUTLINE_ALPHA,
  HEADLESS_CHARACTER_ALPHA,
  HOVERED_OUTLINE_ALPHA,
  MOOD_BADGE_OFFSET_X,
  MOOD_BADGE_OFFSET_Y,
  MOOD_EMOTE_FADE_SEC,
  MOOD_PARTICLE_COLORS,
  MOOD_SMASH_BADGE_OFFSET_Y,
  OUTLINE_Z_SORT_OFFSET,
  SEAT_AVAILABLE_COLOR,
  SEAT_BUSY_COLOR,
  SEAT_OWN_COLOR,
  SELECTED_OUTLINE_ALPHA,
  UNCOLORED,
} from '../../constants.js';
import { officeSettings } from '../../settings/settingsStore.js';
import { getColorizedFloorSprite, hasFloorSprites, WALL_COLOR } from '../floorTiles.js';
import { moodSettings } from '../moodSettings.js';
import { mapOffset } from '../projection.js';
import {
  getCarpetJunctionSprite,
  getCarpetPaletteKey,
  hasCarpetSprites,
} from '../sprites/carpetTiles.js';
import { getMoodEmoteSprite } from '../sprites/moodSprites.js';
import { getPetSprites } from '../sprites/petSpriteData.js';
import { getCachedSprite, getOutlineSprite } from '../sprites/spriteCache.js';
import { BUBBLE_HEART_SPRITE, getCharacterSprites } from '../sprites/spriteData.js';
import type {
  AreaDefinition,
  CarpetTile,
  Character,
  FurnitureInstance,
  MoodParticle,
  OfficeLayout,
  Pet,
  Seat,
  TileType as TileTypeVal,
} from '../types.js';
import { CharacterState, TILE_SIZE, TileType } from '../types.js';
import { getWallInstances, hasWallSprites, wallColorToHex } from '../wallTiles.js';
import type { BuildoutRender } from './buildout.js';
import type { DissolvingSprite } from './buildoutRender.js';
import { buildoutSceneDissolves, renderFloorDissolves } from './buildoutRender.js';
import {
  characterMoodOffset,
  moodBadgeWorldPos,
  shakingFurnitureOffsets,
} from './characterMood.js';
import { getCharacterSprite } from './characters.js';
import type { EditorRenderState } from './editorOverlay.js';
import { renderEditorOverlay } from './editorOverlay.js';
import { renderMatrixEffect, renderMatrixSprite } from './matrixEffect.js';
import { getPetSpriteData } from './petEntity.js';

export type { EditorRenderState } from './editorOverlay.js';

const reducedMotionQuery =
  typeof window !== 'undefined'
    ? (window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null)
    : null;
let reducedMotionActive = reducedMotionQuery?.matches ?? false;
reducedMotionQuery?.addEventListener?.('change', (e) => {
  reducedMotionActive = e.matches;
});

// ── Render functions ────────────────────────────────────────────

/**
 * Render the carpet layer. Called AFTER renderTileGrid and BEFORE seat
 * indicators / characters / furniture.
 *
 * Per junction (cols+1 × rows+1 grid of corners), we gather every
 * (variant, palette) pair from the up-to-4 adjacent tiles. Each pair becomes
 * one local "layer" drawn in ascending `order`, so the highest-order carpet
 * visually wins at overlaps. Sprite anchor: each 16×16 junction sprite is
 * centered on the corner — drawn at (offsetX + jx*s - halfS, offsetY + jy*s - halfS).
 *
 * @internal
 */
export function renderCarpetLayer(
  ctx: CanvasRenderingContext2D,
  carpetTiles: Array<CarpetTile | null>,
  cols: number,
  rows: number,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  if (!hasCarpetSprites()) return;
  if (!carpetTiles || carpetTiles.length === 0) return;

  const s = TILE_SIZE * zoom;
  const halfS = s / 2;

  for (let jy = 0; jy <= rows; jy++) {
    for (let jx = 0; jx <= cols; jx++) {
      const localGroups = new Map<
        string,
        {
          variant: number;
          color: ColorValue;
          accentColor: ColorValue;
          paletteKey: string;
          order: number;
        }
      >();

      const adjacent = [
        { col: jx - 1, row: jy - 1 }, // NW
        { col: jx, row: jy - 1 }, // NE
        { col: jx, row: jy }, // SE
        { col: jx - 1, row: jy }, // SW
      ];

      for (const pos of adjacent) {
        if (pos.col < 0 || pos.row < 0 || pos.col >= cols || pos.row >= rows) continue;
        const tile = carpetTiles[pos.row * cols + pos.col];
        if (!tile) continue;
        const color = tile.color ?? CARPET_DEFAULT_COLOR;
        const accentColor = tile.accentColor ?? CARPET_DEFAULT_ACCENT_COLOR;
        const paletteKey = getCarpetPaletteKey(color, accentColor);
        const key = `${tile.variant}:${paletteKey}`;
        const order = tile.order ?? 0;
        const existing = localGroups.get(key);
        if (!existing || order > existing.order) {
          localGroups.set(key, { variant: tile.variant, color, accentColor, paletteKey, order });
        }
      }

      if (localGroups.size === 0) continue;

      // Ascending order → drawn lowest first; highest-order layer ends on top.
      const ordered = [...localGroups.values()].sort((a, b) => a.order - b.order);
      for (const { variant, color, accentColor, paletteKey } of ordered) {
        const sprite = getCarpetJunctionSprite(
          jx,
          jy,
          variant,
          carpetTiles,
          cols,
          rows,
          color,
          accentColor,
          paletteKey,
        );
        if (!sprite) continue;
        const cached = getCachedSprite(sprite, zoom);
        ctx.drawImage(cached, offsetX + jx * s - halfS, offsetY + jy * s - halfS);
      }
    }
  }
}

/**
 * Translucent per-tile color wash for Areas. Runs ABOVE carpets/floor and
 * BELOW seat indicators / characters / furniture. The active area (the one
 * the editor has currently selected) gets a multiplier-bumped alpha so users
 * can see which area they're editing without changing every other area's
 * visibility.
 *
 * @internal
 */
export function renderAreaOverlay(
  ctx: CanvasRenderingContext2D,
  areaTiles: Array<string | null> | undefined,
  areas: AreaDefinition[] | undefined,
  cols: number,
  rows: number,
  offsetX: number,
  offsetY: number,
  zoom: number,
  activeAreaLabel?: string | null,
): void {
  if (!areaTiles || areaTiles.length === 0) return;
  if (!areas || areas.length === 0) return;

  const s = TILE_SIZE * zoom;
  const colorMap = new Map<string, string>();
  for (const a of areas) colorMap.set(a.label, a.color);

  ctx.save();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const label = areaTiles[r * cols + c];
      if (!label) continue;
      const color = colorMap.get(label);
      if (!color) continue;
      ctx.globalAlpha =
        activeAreaLabel === label
          ? AREA_OVERLAY_ALPHA * AREA_ACTIVE_ALPHA_MULTIPLIER
          : AREA_OVERLAY_ALPHA;
      ctx.fillStyle = color;
      ctx.fillRect(offsetX + c * s, offsetY + r * s, s, s);
    }
  }
  ctx.restore();
}

/**
 * Render the centroid label for each Area, ABOVE characters/bubbles. Centroid
 * = arithmetic mean of all tile centers belonging to a given label. Pixel-art
 * drop shadow (no blur) for legibility on light backgrounds.
 *
 * @internal
 */
export function renderAreaLabels(
  ctx: CanvasRenderingContext2D,
  areaTiles: Array<string | null> | undefined,
  areas: AreaDefinition[] | undefined,
  cols: number,
  rows: number,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  if (!areaTiles || areaTiles.length === 0) return;
  if (!areas || areas.length === 0) return;

  const s = TILE_SIZE * zoom;
  const colorMap = new Map<string, string>();
  for (const a of areas) colorMap.set(a.label, a.color);

  // Centroid accumulator: label → { sumX, sumY, count }.
  const centroids = new Map<string, { sumX: number; sumY: number; count: number }>();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const label = areaTiles[r * cols + c];
      if (!label) continue;
      const acc = centroids.get(label);
      if (acc) {
        acc.sumX += c;
        acc.sumY += r;
        acc.count += 1;
      } else {
        centroids.set(label, { sumX: c, sumY: r, count: 1 });
      }
    }
  }

  if (centroids.size === 0) return;

  const fontSize = Math.max(AREA_LABEL_FONT_SIZE_PX * zoom, AREA_LABEL_MIN_FONT_SIZE_PX);

  ctx.save();
  ctx.font = `bold ${fontSize}px 'FS Pixel Sans'`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const [label, acc] of centroids) {
    const cx = offsetX + (acc.sumX / acc.count + 0.5) * s;
    const cy = offsetY + (acc.sumY / acc.count + 0.5) * s;

    // Pixel-art drop shadow (1px right + down, no blur).
    ctx.globalAlpha = AREA_LABEL_SHADOW_ALPHA;
    ctx.fillStyle = AREA_LABEL_SHADOW_COLOR;
    ctx.fillText(label, cx + 1, cy + 1);

    // Main label — area's own color, falling back to white if missing.
    ctx.globalAlpha = AREA_LABEL_ALPHA;
    ctx.fillStyle = colorMap.get(label) ?? AREA_LABEL_FALLBACK_COLOR;
    ctx.fillText(label, cx, cy);
  }
  ctx.restore();
}

/** @internal */
export function renderTileGrid(
  ctx: CanvasRenderingContext2D,
  tileMap: TileTypeVal[][],
  offsetX: number,
  offsetY: number,
  zoom: number,
  tileColors?: Array<ColorValue | null>,
  cols?: number,
): void {
  const s = TILE_SIZE * zoom;
  const useSpriteFloors = hasFloorSprites();
  const tmRows = tileMap.length;
  const tmCols = tmRows > 0 ? tileMap[0].length : 0;
  const layoutCols = cols ?? tmCols;

  // Floor tiles + wall base color
  for (let r = 0; r < tmRows; r++) {
    for (let c = 0; c < tmCols; c++) {
      const tile = tileMap[r][c];

      // Skip VOID tiles entirely (transparent)
      if (tile === TileType.VOID) continue;

      if (tile === TileType.WALL || !useSpriteFloors) {
        // Wall tiles or fallback: solid color
        if (tile === TileType.WALL) {
          const colorIdx = r * layoutCols + c;
          const wallColor = tileColors?.[colorIdx];
          ctx.fillStyle = wallColor ? wallColorToHex(wallColor) : WALL_COLOR;
        } else {
          ctx.fillStyle = FALLBACK_FLOOR_COLOR;
        }
        ctx.fillRect(offsetX + c * s, offsetY + r * s, s, s);
        continue;
      }

      // Floor tile: get colorized sprite
      const colorIdx = r * layoutCols + c;
      const color = tileColors?.[colorIdx] ?? UNCOLORED;
      const sprite = getColorizedFloorSprite(tile, color);
      const cached = getCachedSprite(sprite, zoom);
      ctx.drawImage(cached, offsetX + c * s, offsetY + r * s);
    }
  }
}

interface ZDrawable {
  zY: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

/** @internal */
export function renderScene(
  ctx: CanvasRenderingContext2D,
  furniture: FurnitureInstance[],
  characters: Character[],
  offsetX: number,
  offsetY: number,
  zoom: number,
  selection: Pick<SelectionRenderState, 'selectedAgentId' | 'hoveredAgentId' | 'hoveredPieceUid'>,
  pets: Pet[] = [],
  dissolving: DissolvingSprite[] = [],
  furnitureShakes?: ReadonlyMap<string, { dx: number; dy: number }>,
  moodsEnabled = moodSettings().enabled,
  reducedMotion = reducedMotionActive,
): void {
  const { selectedAgentId, hoveredAgentId } = selection;
  const hoveredPieceUid = selection.hoveredPieceUid ?? null;
  const drawables: ZDrawable[] = [];

  // A Buildout's removed walls and furniture, dissolving in matrix rain where they stood
  for (const d of dissolving) {
    const { instance, timer, seeds } = d;
    const sprite = instance.sprite; // mirrored ones come flipped (spritesOf)
    const fx = offsetX + instance.x * zoom;
    const fy = offsetY + instance.y * zoom;
    drawables.push({
      zY: instance.zY,
      draw: (c) => renderMatrixSprite(c, sprite, fx, fy, zoom, { kind: 'despawn', timer, seeds }),
    });
  }

  // Furniture
  for (const f of furniture) {
    const cached = getCachedSprite(f.sprite, zoom);
    const shake = f.uid ? furnitureShakes?.get(f.uid) : undefined;
    const fx = offsetX + (f.x + (shake?.dx ?? 0)) * zoom;
    const fy = offsetY + (f.y + (shake?.dy ?? 0)) * zoom;
    // A hovered piece: a character's selection outline, faint, sorted just before it.
    if (hoveredPieceUid !== null && f.uid === hoveredPieceUid) {
      const outline = getCachedSprite(getOutlineSprite(f.sprite), zoom);
      const mirrored = f.mirrored === true;
      drawables.push({
        zY: f.zY - OUTLINE_Z_SORT_OFFSET,
        draw: (c) => {
          c.save();
          c.globalAlpha = FURNITURE_HOVER_OUTLINE_ALPHA;
          if (mirrored) {
            // The outline is the sprite's, a sprite pixel bigger all round: flip it the same way.
            c.translate(fx + cached.width + zoom, fy - zoom);
            c.scale(-1, 1);
            c.drawImage(outline, 0, 0);
          } else {
            c.drawImage(outline, fx - zoom, fy - zoom);
          }
          c.restore();
        },
      });
    }
    if (f.mirrored) {
      drawables.push({
        zY: f.zY,
        draw: (c) => {
          c.save();
          c.translate(fx + cached.width, fy);
          c.scale(-1, 1);
          c.drawImage(cached, 0, 0);
          c.restore();
        },
      });
    } else {
      drawables.push({
        zY: f.zY,
        draw: (c) => {
          c.drawImage(cached, fx, fy);
        },
      });
    }
  }

  // Characters
  for (const ch of characters) {
    if (ch.spawnHeld) continue; // not here yet: its launcher is on its way
    const sprites = getCharacterSprites(ch.palette, ch.repeat, ch.blinkShut > 0);
    const spriteData = getCharacterSprite(ch, sprites);
    const cached = getCachedSprite(spriteData, zoom);
    // Sitting offset: shift character down when seated so they visually sit in the chair
    const sittingOffset = ch.state === CharacterState.TYPE ? CHARACTER_SITTING_OFFSET_PX : 0;
    const moodOff = characterMoodOffset(ch, moodsEnabled, reducedMotion);
    // Anchor at bottom-center of character — round to integer device pixels
    const drawX = Math.round(offsetX + (ch.x + moodOff.dx) * zoom - cached.width / 2);
    const drawY = Math.round(offsetY + (ch.y + sittingOffset + moodOff.dy) * zoom - cached.height);

    // Sort characters by bottom of their tile (not center) so they render
    // in front of same-row furniture (e.g. chairs) but behind furniture
    // at lower rows (e.g. desks, bookshelves that occlude from below).
    const charZY = ch.y + TILE_SIZE / 2 + CHARACTER_Z_SORT_OFFSET;

    // Headless agents (adopted, no terminal to focus) render translucent while
    // the "Display headless as ghosts" setting is on (read from the settings
    // store every frame, so a toggle shows on the next one).
    const alpha =
      ch.isHeadless && officeSettings().ghostHeadlessAgents ? HEADLESS_CHARACTER_ALPHA : 1;

    // Matrix spawn/despawn effect — skip outline, use per-pixel rendering
    if (ch.matrixEffect) {
      const mDrawX = drawX;
      const mDrawY = drawY;
      const mSpriteData = spriteData;
      const mCh = ch;
      drawables.push({
        zY: charZY,
        draw: (c) => {
          c.save();
          c.globalAlpha = alpha;
          renderMatrixEffect(c, mCh, mSpriteData, mDrawX, mDrawY, zoom);
          c.restore();
        },
      });
      continue;
    }

    // White outline: full opacity for selected, 50% for hover
    const isSelected = selectedAgentId !== null && ch.id === selectedAgentId;
    const isHovered = hoveredAgentId !== null && ch.id === hoveredAgentId;
    if (isSelected || isHovered) {
      const outlineAlpha = isSelected ? SELECTED_OUTLINE_ALPHA : HOVERED_OUTLINE_ALPHA;
      const outlineData = getOutlineSprite(spriteData);
      const outlineCached = getCachedSprite(outlineData, zoom);
      const olDrawX = drawX - zoom; // 1 sprite-pixel offset, scaled
      const olDrawY = drawY - zoom; // outline follows sitting offset via drawY
      drawables.push({
        zY: charZY - OUTLINE_Z_SORT_OFFSET, // sort just before character
        draw: (c) => {
          c.save();
          c.globalAlpha = outlineAlpha;
          c.drawImage(outlineCached, olDrawX, olDrawY);
          c.restore();
        },
      });
    }

    drawables.push({
      zY: charZY,
      draw: (c) => {
        if (alpha === 1) {
          c.drawImage(cached, drawX, drawY);
          return;
        }
        c.save();
        c.globalAlpha = alpha;
        c.drawImage(cached, drawX, drawY);
        c.restore();
      },
    });
  }

  // ── Pets ──────────────────────────────────────────────
  for (const pet of pets) {
    const petSprites = getPetSprites(pet.petType);
    const spriteData = getPetSpriteData(pet, petSprites);
    if (!spriteData) continue;

    const cached = getCachedSprite(spriteData, zoom);
    // Anchor at bottom-center at (pet.x, pet.y) — round to integer device pixels
    const drawX = Math.round(offsetX + pet.x * zoom - cached.width / 2);
    const drawY = Math.round(offsetY + pet.y * zoom - cached.height);

    // Z-sort key: matches the chair/character "row boundary" formula.
    // pet.y is the pixel center, so + TILE_SIZE/2 lifts us to the row's bottom edge.
    const petZY = pet.y + TILE_SIZE / 2;

    drawables.push({
      zY: petZY,
      draw: (c) => {
        c.drawImage(cached, drawX, drawY);
      },
    });
  }

  // Sort by Y (lower = in front = drawn later)
  drawables.sort((a, b) => a.zY - b.zY);

  for (const d of drawables) {
    d.draw(ctx);
  }
}

// ── Seat indicators ─────────────────────────────────────────────

function renderSeatIndicators(
  ctx: CanvasRenderingContext2D,
  seats: Map<string, Seat>,
  characters: Map<number, Character>,
  selectedAgentId: number | null,
  hoveredTile: { col: number; row: number } | null,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  if (selectedAgentId === null || !hoveredTile) return;
  const selectedChar = characters.get(selectedAgentId);
  if (!selectedChar) return;

  // Only show indicator for the hovered seat tile
  for (const [uid, seat] of seats) {
    if (seat.seatCol !== hoveredTile.col || seat.seatRow !== hoveredTile.row) continue;

    const s = TILE_SIZE * zoom;
    const x = offsetX + seat.seatCol * s;
    const y = offsetY + seat.seatRow * s;

    if (selectedChar.seatId === uid) {
      // Selected agent's own seat — blue
      ctx.fillStyle = SEAT_OWN_COLOR;
    } else if (!seat.assigned) {
      // Available seat — green
      ctx.fillStyle = SEAT_AVAILABLE_COLOR;
    } else {
      // Busy (assigned to another agent) — red
      ctx.fillStyle = SEAT_BUSY_COLOR;
    }
    ctx.fillRect(x, y, s, s);
    break;
  }
}

// ── Speech bubbles ──────────────────────────────────────────────
// Character bubbles (permission dots / done checkmark) are rendered by
// ToolOverlay as DOM elements so they stack ABOVE the DOM status labels —
// canvas content can never out-paint the DOM overlay. Pet heart bubbles stay
// here: pets have no overlay labels to collide with.

function drawMoodParticle(
  ctx: CanvasRenderingContext2D,
  p: MoodParticle,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const fadeTail = Math.min(0.35, p.maxLife);
  const alpha = p.life < fadeTail ? Math.max(0, p.life / fadeTail) : 1;
  const px = Math.round(offsetX + p.x * zoom);
  const py = Math.round(offsetY + p.y * zoom);

  ctx.save();
  if (p.kind === 'steam') {
    ctx.globalAlpha = alpha * 0.72;
    const sz = p.size * zoom;
    ctx.fillStyle = p.color;
    ctx.fillRect(px, py, sz, sz);
  } else if (p.kind === 'zzz') {
    // Crisp 3x4 pixel mini 'z' glyph with 1px shadow
    ctx.globalAlpha = alpha * 0.9;
    const zPixels: ReadonlyArray<readonly [number, number]> = [
      [0, 0],
      [1, 0],
      [2, 0],
      [1, 1],
      [0, 2],
      [0, 3],
      [1, 3],
      [2, 3],
    ];
    ctx.fillStyle = MOOD_PARTICLE_COLORS.zzzShadow;
    for (const [gx, gy] of zPixels) {
      ctx.fillRect(px + (gx + 1) * zoom, py + (gy + 1) * zoom, zoom, zoom);
    }
    ctx.fillStyle = p.color;
    for (const [gx, gy] of zPixels) {
      ctx.fillRect(px + gx * zoom, py + gy * zoom, zoom, zoom);
    }
  } else if (p.kind === 'star') {
    // Tiny 3x3 cross sparkle
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.fillRect(px, py - zoom, zoom, zoom * 3);
    ctx.fillRect(px - zoom, py, zoom * 3, zoom);
  } else if (p.kind === 'keycap') {
    ctx.globalAlpha = alpha;
    const sz = p.size * zoom;
    ctx.fillStyle = MOOD_PARTICLE_COLORS.keycapDark;
    ctx.fillRect(px, py + zoom, sz, sz);
    ctx.fillStyle = p.color;
    ctx.fillRect(px, py, sz, sz);
  } else {
    ctx.globalAlpha = alpha;
    const sz = p.size * zoom;
    ctx.fillStyle = p.color;
    ctx.fillRect(px, py, sz, sz);
  }
  ctx.restore();
}

function renderCharacterMoods(
  ctx: CanvasRenderingContext2D,
  characters: Character[],
  offsetX: number,
  offsetY: number,
  zoom: number,
  moodsEnabled: boolean,
): void {
  if (!moodsEnabled) return;
  for (const ch of characters) {
    if (ch.isGreeter || ch.spawnHeld || ch.matrixEffect !== null) continue;
    for (const p of ch.mood.particles) {
      drawMoodParticle(ctx, p, offsetX, offsetY, zoom);
    }
    const emote = ch.mood.emote;
    if (!emote) continue;
    const sprite = getMoodEmoteSprite(emote);
    const cached = getCachedSprite(sprite, zoom);
    const pos = moodBadgeWorldPos(
      ch,
      sprite[0].length,
      sprite.length,
      MOOD_BADGE_OFFSET_X,
      MOOD_BADGE_OFFSET_Y,
      MOOD_SMASH_BADGE_OFFSET_Y,
    );
    const alpha =
      ch.mood.emoteTimer < MOOD_EMOTE_FADE_SEC
        ? Math.max(0, ch.mood.emoteTimer / MOOD_EMOTE_FADE_SEC)
        : 1;
    const drawX = Math.round(offsetX + pos.x * zoom);
    const drawY = Math.round(offsetY + pos.y * zoom);
    ctx.save();
    if (alpha < 1) ctx.globalAlpha = alpha;
    ctx.drawImage(cached, drawX, drawY);
    ctx.restore();
  }
}

function renderPetBubbles(
  ctx: CanvasRenderingContext2D,
  pets: Pet[],
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  for (const pet of pets) {
    if (!pet.bubbleType) continue;

    const sprite = BUBBLE_HEART_SPRITE;

    // Fade in the last BUBBLE_FADE_DURATION_SEC of the lifetime
    let alpha = 1.0;
    if (pet.bubbleTimer < BUBBLE_FADE_DURATION_SEC) {
      alpha = Math.max(0, pet.bubbleTimer / BUBBLE_FADE_DURATION_SEC);
    }

    const cached = getCachedSprite(sprite, zoom);
    // Anchor: centered above the pet's head. Pet is anchored bottom-center at
    // (pet.x, pet.y); sprite is ~16 tall, so back up TILE_SIZE pixels and add
    // a 1-sprite-pixel gap (scaled by zoom).
    const bubbleX = Math.round(offsetX + pet.x * zoom - cached.width / 2);
    const bubbleY = Math.round(offsetY + (pet.y - TILE_SIZE) * zoom - cached.height - 1 * zoom);

    ctx.save();
    if (alpha < 1.0) ctx.globalAlpha = alpha;
    ctx.drawImage(cached, bubbleX, bubbleY);
    ctx.restore();
  }
}

export interface SelectionRenderState {
  selectedAgentId: number | null;
  hoveredAgentId: number | null;
  /** The hovered piece of interactive furniture (outlined faintly), or null. None
   *  while the layout editor is open: opening it clears the hover (OfficeCanvas). */
  hoveredPieceUid?: string | null;
  hoveredTile: { col: number; row: number } | null;
  seats: Map<string, Seat>;
  characters: Map<number, Character>;
}

/** Everything one frame draws: the canvas and camera, what the office shows
 *  (layout, tile map, furniture, characters, pets), and the overlays. */
export interface FrameInput {
  canvasWidth: number;
  canvasHeight: number;
  zoom: number;
  panX: number;
  panY: number;
  /** The layout as shown (during a Buildout, as built so far): its size, tile
   *  colours, wall sets, carpets and Areas. */
  layout: OfficeLayout;
  /** The shown layout's tile map. */
  tileMap: TileTypeVal[][];
  furniture: FurnitureInstance[];
  characters: Character[];
  pets?: Pet[];
  selection?: SelectionRenderState;
  editor?: EditorRenderState;
  showAreas?: boolean;
  activeAreaLabel?: string | null;
  /** The Buildout playing, if any (its dissolving removals). */
  buildout?: BuildoutRender | null;
  /** Seat uid → paired workstation uid (so smashing a keyboard shakes its PC & desk). */
  seatWorkstations?: ReadonlyMap<string, string>;
}

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  frame: FrameInput,
): { offsetX: number; offsetY: number } {
  const { canvasWidth, canvasHeight, zoom, panX, panY, layout, tileMap, furniture, characters } =
    frame;
  const { selection, editor, showAreas, activeAreaLabel, pets, buildout, seatWorkstations } = frame;
  const { tileColors, carpetTiles, areas, areaTiles } = layout;
  const layoutCols = layout.cols;
  // Clear
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);

  const cols = layout.cols;
  const rows = layout.rows;

  // Center map in viewport + pan offset (integer device pixels). Shared with
  // the DOM overlays so a label lands exactly on the sprite it belongs to.
  const { offsetX, offsetY } = mapOffset(canvasWidth, canvasHeight, cols, rows, zoom, panX, panY);

  // Draw tiles (floor + wall base color)
  renderTileGrid(ctx, tileMap, offsetX, offsetY, zoom, tileColors, layoutCols);

  // Carpet layer (above floor, below seat indicators / furniture / characters)
  if (carpetTiles && carpetTiles.length > 0) {
    renderCarpetLayer(ctx, carpetTiles, cols, rows, offsetX, offsetY, zoom);
  }

  // A Buildout's erased floor, dissolving (above the floor it left, below everything else)
  if (buildout && buildout.dissolving.length > 0) {
    renderFloorDissolves(ctx, buildout, offsetX, offsetY, zoom);
  }

  // Area overlay (translucent color wash) — above carpets, below seat indicators
  if (showAreas) {
    renderAreaOverlay(ctx, areaTiles, areas, cols, rows, offsetX, offsetY, zoom, activeAreaLabel);
  }

  // Seat indicators (below furniture/characters, on top of floor)
  if (selection) {
    renderSeatIndicators(
      ctx,
      selection.seats,
      selection.characters,
      selection.selectedAgentId,
      selection.hoveredTile,
      offsetX,
      offsetY,
      zoom,
    );
  }

  // Build wall instances for z-sorting with furniture and characters
  const wallInstances = hasWallSprites() ? getWallInstances(tileMap, layout) : [];
  const allFurniture = wallInstances.length > 0 ? [...wallInstances, ...furniture] : furniture;

  // Draw walls + furniture + characters (z-sorted)
  const moodsOn = moodSettings().enabled;
  const furnitureShakes =
    moodsOn && selection && seatWorkstations
      ? shakingFurnitureOffsets(
          characters,
          selection.seats,
          seatWorkstations,
          layout.furniture,
          moodsOn,
          reducedMotionActive,
        )
      : undefined;
  renderScene(
    ctx,
    allFurniture,
    characters,
    offsetX,
    offsetY,
    zoom,
    selection ?? { selectedAgentId: null, hoveredAgentId: null },
    pets ?? [],
    buildout && buildout.dissolving.length > 0 ? buildoutSceneDissolves(buildout) : [],
    furnitureShakes,
    moodsOn,
    reducedMotionActive,
  );

  // Character mood particles & floating comic emote badges (canvas overlay pass)
  renderCharacterMoods(ctx, characters, offsetX, offsetY, zoom, moodsOn);

  // Character speech bubbles render in ToolOverlay (DOM, above the labels).
  // Pet heart bubbles (canvas overlay pass)
  if (pets && pets.length > 0) {
    renderPetBubbles(ctx, pets, offsetX, offsetY, zoom);
  }

  // Area labels (above bubbles + characters, below editor overlays)
  if (showAreas) {
    renderAreaLabels(ctx, areaTiles, areas, cols, rows, offsetX, offsetY, zoom);
  }

  // Editor overlays
  if (editor) {
    renderEditorOverlay(ctx, editor, { cols, rows, offsetX, offsetY, zoom, tileMap });
  }

  return { offsetX, offsetY };
}
