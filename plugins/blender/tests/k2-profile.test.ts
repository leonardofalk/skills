import assert from 'node:assert/strict';
import test from 'node:test';

import { CREALITY_K2_FDM_PROFILE_V1 } from '../scripts/lib/k2-profile.ts';

test('Creality K2 FDM profile has the exact v1 values', () => {
  assert.deepEqual(CREALITY_K2_FDM_PROFILE_V1, {
    schemaVersion: 1,
    name: 'creality-k2',
    physicalVolumeMm: [260, 260, 260],
    plannerEnvelopeMm: [250, 250, 250],
    nozzleDiameterMm: 0.4,
    filamentDiameterMm: 1.75,
    defaultMaterial: 'PLA',
  });
});

test('Creality K2 FDM profile is deeply immutable', () => {
  assert.ok(Object.isFrozen(CREALITY_K2_FDM_PROFILE_V1));
  assert.ok(Object.isFrozen(CREALITY_K2_FDM_PROFILE_V1.physicalVolumeMm));
  assert.ok(Object.isFrozen(CREALITY_K2_FDM_PROFILE_V1.plannerEnvelopeMm));
  assert.throws(() => {
    (CREALITY_K2_FDM_PROFILE_V1 as { name: string }).name = 'changed';
  }, TypeError);
  assert.throws(() => {
    (CREALITY_K2_FDM_PROFILE_V1.physicalVolumeMm as number[])[0] = 0;
  }, TypeError);
  assert.throws(() => {
    (CREALITY_K2_FDM_PROFILE_V1.plannerEnvelopeMm as number[])[0] = 0;
  }, TypeError);
  assert.equal(CREALITY_K2_FDM_PROFILE_V1.name, 'creality-k2');
  assert.deepEqual(CREALITY_K2_FDM_PROFILE_V1.physicalVolumeMm, [260, 260, 260]);
  assert.deepEqual(CREALITY_K2_FDM_PROFILE_V1.plannerEnvelopeMm, [250, 250, 250]);
});
