/**
 * Lounge / sofa resting seats for idle characters.
 *
 * Workstations belong to agents via `Character.seatId`; non-workstation sofas,
 * cushioned chairs, benches, and seats in a Lounge area form the shared rest
 * pool. Idle agents claim one temporarily in `Character.restSeatId`, walk over
 * to sit and relax (or doze off), and release it immediately when work resumes
 * or they stand up again.
 */

import { findPath } from '../../../../core/src/layout/tileMap.js';
import type { Character, OfficeLayout, Seat, TileType as TileTypeVal } from '../types.js';

const SOFA_TYPE_RE = /^(SOFA|COUCH)/i;
const LOUNGE_SEAT_TYPE_RE = /^(CUSHIONED_CHAIR|CUSHIONED_BENCH|WOODEN_BENCH|LOUNGE)/i;

/** Whether a furniture type is a sofa/couch (top priority for idle rest). */
export function isSofaFurnitureType(type: string): boolean {
  return SOFA_TYPE_RE.test(type);
}

/** Whether a furniture type is a secondary lounge/break seat (cushioned chair, bench). */
export function isLoungeChairFurnitureType(type: string): boolean {
  return LOUNGE_SEAT_TYPE_RE.test(type);
}

function seatAreaLabel(layout: OfficeLayout, seat: Seat): string | null {
  const tiles = layout.areaTiles;
  if (!tiles || tiles.length === 0) return null;
  const idx = seat.seatRow * layout.cols + seat.seatCol;
  if (idx < 0 || idx >= tiles.length) return null;
  return tiles[idx] ?? null;
}

/** Return tiered candidate lounge seat uids (excluding workstation seats and
 *  permanently assigned agent seats). */
export function collectLoungeSeatTiers(
  layout: OfficeLayout,
  seats: ReadonlyMap<string, Seat>,
  seatWorkstations: ReadonlyMap<string, string>,
): { sofas: string[]; loungeChairs: string[]; loungeAreaSeats: string[] } {
  const typeByUid = new Map<string, string>();
  for (const item of layout.furniture) {
    typeByUid.set(item.uid, item.type);
  }

  const sofas: string[] = [];
  const loungeChairs: string[] = [];
  const loungeAreaSeats: string[] = [];

  for (const [uid, seat] of seats) {
    if (seat.assigned) continue;
    if (seatWorkstations.has(uid)) continue;

    const itemUid = uid.split(':')[0];
    const type = typeByUid.get(itemUid) ?? '';
    if (isSofaFurnitureType(type)) {
      sofas.push(uid);
    } else if (isLoungeChairFurnitureType(type)) {
      loungeChairs.push(uid);
    } else if (seatAreaLabel(layout, seat)?.toLowerCase() === 'lounge') {
      loungeAreaSeats.push(uid);
    }
  }

  return { sofas, loungeChairs, loungeAreaSeats };
}

/** True when the layout has at least one lounge/sofa seat available in principle. */
export function hasAnyLoungeSeats(
  layout: OfficeLayout,
  seats: ReadonlyMap<string, Seat>,
  seatWorkstations: ReadonlyMap<string, string>,
): boolean {
  const { sofas, loungeChairs, loungeAreaSeats } = collectLoungeSeatTiers(
    layout,
    seats,
    seatWorkstations,
  );
  return sofas.length > 0 || loungeChairs.length > 0 || loungeAreaSeats.length > 0;
}

/** Shuffle a shallow copy of an array using `rand`. */
function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Pick an unclaimed, path-reachable lounge seat (preferring sofas, then
 * cushioned chairs/benches, then other Lounge-area seats) and return its uid
 * and computed path. Temporarily unblocks each candidate tile during BFS so
 * chair footprints stay blocked for normal walking.
 */
export function pickReachableLoungeSeat(
  ch: Character,
  layout: OfficeLayout,
  seats: ReadonlyMap<string, Seat>,
  seatWorkstations: ReadonlyMap<string, string>,
  characters: ReadonlyMap<number, Character>,
  tileMap: TileTypeVal[][],
  blockedTiles: Set<string>,
  rand: () => number = Math.random,
): { seatId: string; path: Array<{ col: number; row: number }> } | null {
  const claimed = new Set<string>();
  for (const other of characters.values()) {
    if (other.id !== ch.id && other.restSeatId) {
      claimed.add(other.restSeatId);
    }
  }

  const { sofas, loungeChairs, loungeAreaSeats } = collectLoungeSeatTiers(
    layout,
    seats,
    seatWorkstations,
  );

  for (const tier of [sofas, loungeChairs, loungeAreaSeats]) {
    const free = tier.filter((uid) => uid !== ch.seatId && !claimed.has(uid));
    if (free.length === 0) continue;
    for (const uid of shuffled(free, rand)) {
      const seat = seats.get(uid);
      if (!seat) continue;
      if (ch.tileCol === seat.seatCol && ch.tileRow === seat.seatRow) {
        return { seatId: uid, path: [] };
      }
      const key = `${seat.seatCol},${seat.seatRow}`;
      const wasBlocked = blockedTiles.delete(key);
      const path = findPath(
        ch.tileCol,
        ch.tileRow,
        seat.seatCol,
        seat.seatRow,
        tileMap,
        blockedTiles,
      );
      if (wasBlocked) blockedTiles.add(key);
      if (path.length > 0) {
        return { seatId: uid, path };
      }
    }
  }

  return null;
}
