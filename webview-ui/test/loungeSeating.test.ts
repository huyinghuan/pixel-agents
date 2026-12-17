/**
 * Unit tests for lounge/sofa resting behavior: idle agents stroll to free
 * sofas/cushioned lounge chairs, sit facing the sofa direction, never collide
 * on the same sofa tile, doze off after resting, and immediately return to
 * their own workstation seat when work resumes.
 */

import assert from 'node:assert/strict';

import { beforeAll, describe, expect, it } from 'vitest';

import { MOOD_NAP_IDLE_SEC } from '../src/constants.js';
import { isDozingOff } from '../src/office/engine/characterMood.js';
import {
  collectLoungeSeatTiers,
  isLoungeChairFurnitureType,
  isSofaFurnitureType,
} from '../src/office/engine/loungeSeating.js';
import { OfficeState } from '../src/office/engine/officeState.js';
import type { LoadedAssetData } from '../src/office/layout/furnitureCatalog.js';
import { buildDynamicCatalog } from '../src/office/layout/furnitureCatalog.js';
import type { OfficeLayout } from '../src/office/types.js';
import { CharacterState, Direction, TileType } from '../src/office/types.js';

beforeAll(() => {
  const catalog: LoadedAssetData['catalog'] = [
    {
      id: 'WOODEN_CHAIR_SIDE',
      label: 'Wooden Chair',
      category: 'chairs',
      width: 16,
      height: 16,
      footprintW: 1,
      footprintH: 1,
      isDesk: false,
      orientation: 'side',
    },
    {
      id: 'TABLE_FRONT',
      label: 'Table',
      category: 'desks',
      width: 16,
      height: 16,
      footprintW: 1,
      footprintH: 1,
      isDesk: true,
    },
    {
      id: 'PC_SIDE_OFF',
      label: 'PC',
      category: 'electronics',
      width: 16,
      height: 16,
      footprintW: 1,
      footprintH: 1,
      isDesk: false,
      canPlaceOnSurfaces: true,
      orientation: 'side',
      interactive: { agentUse: 'workstation' },
    },
    {
      id: 'SOFA_FRONT',
      label: 'Sofa',
      category: 'chairs',
      width: 32,
      height: 16,
      footprintW: 2,
      footprintH: 1,
      isDesk: false,
      orientation: 'front',
    },
    {
      id: 'CUSHIONED_CHAIR_SIDE',
      label: 'Cushioned Chair',
      category: 'chairs',
      width: 16,
      height: 16,
      footprintW: 1,
      footprintH: 1,
      isDesk: false,
      orientation: 'side',
    },
  ];
  const sprites = Object.fromEntries(catalog.map((c) => [c.id, [['x']]]));
  assert.ok(buildDynamicCatalog({ catalog, sprites }));
});

function officeWithSofaLayout(): OfficeLayout {
  const cols = 12;
  const rows = 8;
  return {
    version: 1,
    cols,
    rows,
    tiles: new Array<TileType>(cols * rows).fill(TileType.FLOOR_1),
    furniture: [
      // Two workstations on the left
      { uid: 'chair-1', type: 'WOODEN_CHAIR_SIDE', col: 1, row: 2 },
      { uid: 'desk-1', type: 'TABLE_FRONT', col: 2, row: 2 },
      { uid: 'pc-1', type: 'PC_SIDE_OFF', col: 2, row: 2 },
      { uid: 'chair-2', type: 'WOODEN_CHAIR_SIDE', col: 1, row: 5 },
      { uid: 'desk-2', type: 'TABLE_FRONT', col: 2, row: 5 },
      { uid: 'pc-2', type: 'PC_SIDE_OFF', col: 2, row: 5 },
      // Center 2-seat sofa + cushioned chair
      { uid: 'sofa-1', type: 'SOFA_FRONT', col: 7, row: 3 },
      { uid: 'lounge-1', type: 'CUSHIONED_CHAIR_SIDE', col: 10, row: 6 },
    ],
  };
}

function run(os: OfficeState, seconds: number, step = 1 / 30): void {
  let elapsed = 0;
  while (elapsed < seconds) {
    const dt = Math.min(step, seconds - elapsed);
    os.update(dt);
    elapsed += dt;
  }
}

describe('loungeSeating classification', () => {
  it('prioritizes sofas over cushioned chairs and excludes workstation seats', () => {
    const os = new OfficeState(officeWithSofaLayout());
    expect(isSofaFurnitureType('SOFA_FRONT')).toBe(true);
    expect(isSofaFurnitureType('WOODEN_CHAIR_SIDE')).toBe(false);
    expect(isLoungeChairFurnitureType('CUSHIONED_CHAIR_SIDE')).toBe(true);

    const tiers = collectLoungeSeatTiers(os.getLayout(), os.seats, os.seatWorkstations);
    expect(tiers.sofas.sort()).toEqual(['sofa-1', 'sofa-1:1']);
    expect(tiers.loungeChairs).toEqual(['lounge-1']);
    expect(tiers.sofas).not.toContain('chair-1');
    expect(tiers.sofas).not.toContain('chair-2');
  });
});

describe('idle sofa resting behavior', () => {
  it('sends an idle agent to sit on a sofa, doze off, and return to its desk when active again', () => {
    const os = new OfficeState(officeWithSofaLayout());
    os.addAgent(1, 0, 0, 'chair-1', true);
    const ch = os.characters.get(1)!;
    expect(ch.seatId).toBe('chair-1');

    // Finish work -> idle
    os.setAgentActive(1, false);
    run(os, 35);

    // Should have walked to and sat down on one of the two sofa tiles
    expect(ch.seatId).toBe('chair-1'); // original workstation seat preserved
    expect(['sofa-1', 'sofa-1:1']).toContain(ch.restSeatId);
    expect(ch.state).toBe(CharacterState.TYPE);
    expect(ch.dir).toBe(Direction.DOWN); // SOFA_FRONT faces DOWN
    expect(ch.tileRow).toBe(3);
    expect([7, 8]).toContain(ch.tileCol);

    // Resting on the sofa long enough triggers Zzz napping
    run(os, MOOD_NAP_IDLE_SEC + 5);
    expect(isDozingOff(ch)).toBe(true);

    // Work resumes -> immediately releases sofa and walks back to desk chair-1
    os.setAgentActive(1, true);
    run(os, 15);
    expect(ch.restSeatId).toBeNull();
    expect(ch.state).toBe(CharacterState.TYPE);
    expect(ch.tileCol).toBe(1);
    expect(ch.tileRow).toBe(2);
    expect(ch.dir).toBe(Direction.RIGHT);
  });

  it('keeps two idle agents on distinct sofa tiles without overlapping', () => {
    const os = new OfficeState(officeWithSofaLayout());
    os.addAgent(1, 0, 0, 'chair-1', true);
    os.addAgent(2, 1, 0, 'chair-2', true);

    os.setAgentActive(1, false);
    os.setAgentActive(2, false);
    run(os, 40);

    const c1 = os.characters.get(1)!;
    const c2 = os.characters.get(2)!;
    expect(['sofa-1', 'sofa-1:1']).toContain(c1.restSeatId);
    expect(['sofa-1', 'sofa-1:1']).toContain(c2.restSeatId);
    expect(c1.restSeatId).not.toBe(c2.restSeatId);
    expect(c1.tileCol !== c2.tileCol || c1.tileRow !== c2.tileRow).toBe(true);
  });

  it('keeps an agent waiting for user input at its workstation instead of going to the sofa', () => {
    const os = new OfficeState(officeWithSofaLayout());
    os.addAgent(1, 0, 0, 'chair-1', true);
    os.showWaitingBubble(1, true);
    os.setAgentActive(1, false);
    run(os, 30);

    const ch = os.characters.get(1)!;
    expect(ch.restSeatId ?? null).toBeNull();
    expect(ch.tileCol).toBe(1);
    expect(ch.tileRow).toBe(2);
  });
});
