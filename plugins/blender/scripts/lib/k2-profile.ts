export interface CrealityK2FdmProfileV1 {
  readonly schemaVersion: 1;
  readonly name: 'creality-k2';
  readonly physicalVolumeMm: readonly [260, 260, 260];
  readonly plannerEnvelopeMm: readonly [250, 250, 250];
  readonly nozzleDiameterMm: 0.4;
  readonly filamentDiameterMm: 1.75;
  readonly defaultMaterial: 'PLA';
}

export const CREALITY_K2_FDM_PROFILE_V1: CrealityK2FdmProfileV1 = Object.freeze({
  schemaVersion: 1,
  name: 'creality-k2',
  physicalVolumeMm: Object.freeze([260, 260, 260]),
  plannerEnvelopeMm: Object.freeze([250, 250, 250]),
  nozzleDiameterMm: 0.4,
  filamentDiameterMm: 1.75,
  defaultMaterial: 'PLA',
});
