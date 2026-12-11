import type { LandmarkBuilder } from './types';
import { buildAcademicCenter } from './academicCenter';
import { buildCampusCenter } from './campusCenter';
import { buildEastHall } from './eastHall';
import { buildLargeProjectBuilding } from './largeProjectBuilding';
import { buildMilasHall } from './milasHall';
import { buildWestHall } from './westHall';

/**
 * Hand-modelled landmarks, keyed by the OpenStreetMap building name in campusData.json.
 * A building listed here is built only by its builder; the generic extruder skips it.
 */
export const LANDMARK_BUILDERS: Record<string, LandmarkBuilder> = {
  'Milas Hall': buildMilasHall,
  'Miller Academic Center': buildAcademicCenter,
  'Campus Center': buildCampusCenter,
  'West Hall': buildWestHall,
  'East Hall': buildEastHall,
  'Large Project Building': buildLargeProjectBuilding,
};
