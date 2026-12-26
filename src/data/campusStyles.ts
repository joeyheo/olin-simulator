import { OLIN_HALL_AT, OLIN_HALL_STOREY } from '../scene/babsonOlinHall';
import type { BuildingStyle } from '../scene/contextBuildings';

/**
 * How the Babson and Wellesley buildings look, keyed by OpenStreetMap way id.
 *
 * Storeys and materials come from the sources in docs/SOURCES.md where one says so. Storey
 * heights, colours picked by eye from photographs, and every building without a note are
 * estimates. The facades are simple repeating bays, not surveys of the real windows.
 */
export const CAMPUS_STYLES: Record<string, BuildingStyle> = {
  // ---- Babson
  '116756245': { kind: 'glass', storeys: 2, storeyH: 4.6, roof: 'insetHip', pitch: 0.3, roofMat: 2 }, // Reynolds: brick and glass, low hipped roof (William Rawn, 1997)
  '42650797': { kind: 'glass', storeys: 2, storeyH: 4.6, roof: 'insetHip', pitch: 0.3, roofMat: 2 }, // Sorenson: twin of Reynolds
  '42650814': { kind: 'brickModern', storeys: 3, storeyH: 4.0, tint: '#e6d6cc' }, // Horn Library, Babson Commons and linked halls
  '42650815': { kind: 'brickModern', storeys: 2, storeyH: OLIN_HALL_STOREY, roof: 'flat', plainDoor: true, blank: true, level: OLIN_HALL_AT }, // Olin Hall (Babson): the rest is in babsonOlinHall.ts
  '42650823': { kind: 'brickGeorgian', storeys: 2, storeyH: 4.2, plainDoor: true }, // Tomasso: its portico and steeple are in regionLandmarks.ts
  '42650816': { kind: 'brickGeorgian', storeys: 2, storeyH: 4.2, roof: 'gable', pitch: 0.7 }, // Knight, gabled (OSM)
  '42650824': { kind: 'brickGeorgian', storeys: 3 }, // Blank
  '42650811': { kind: 'brickModern', storeys: 2, storeyH: 5.2 }, // Webster / Len Green complex
  '42650796': { kind: 'concrete', storeys: 1, storeyH: 13, roof: 'flat', tint: '#e6e4dc', plainDoor: true }, // Glavin Chapel: a pale stone cube with one glass wall
  '42650798': { kind: 'brick70', storeys: 2, storeyH: 4 }, // Trim
  '42650783': { kind: 'brick70', storeys: 3 }, // Executive Conference Center
  '42650810': { kind: 'brickGeorgian', storeys: 1, storeyH: 4 }, // Mustard Hall, Lunder admission
  '42650809': { kind: 'brickGeorgian', storeys: 3, storeyH: 3.1 },
  '42650817': { kind: 'brickGeorgian', storeys: 3, storeyH: 3.1 },
  '42650819': { kind: 'brickGeorgian', storeys: 3, storeyH: 3.1 },
  '449733637': { kind: 'brickGeorgian', storeys: 4, storeyH: 3.1 },
  '42650795': { kind: 'brickGeorgian', storeys: 3, storeyH: 3.1 },
  '42650801': { kind: 'brick70', storeys: 3, storeyH: 3 },
  '42650800': { kind: 'brick70', storeys: 3, storeyH: 3 },
  '42650804': { kind: 'brickGeorgian', storeys: 3, storeyH: 3.1 },
  '42650805': { kind: 'brickGeorgian', storeys: 2 },
  '42650807': { kind: 'brickGeorgian', storeys: 2 },
  '42650808': { kind: 'brickGeorgian', storeys: 2 },
  '42650822': { kind: 'brickGeorgian', storeys: 2 },
  '42650825': { kind: 'brickGeorgian', storeys: 1, storeyH: 4 },
  '42650799': { kind: 'commercial', storeys: 1, storeyH: 6 },
  '116756805': { kind: 'brickModern', storeys: 3, roof: 'flat' }, // Hollister: brick with a pale concrete frame, flat roof

  // ---- Wellesley
  '43360023': { kind: 'gothic', storeys: 4, storeyH: 3.8, pitch: 1.0 }, // Green Hall / Founders
  '43360022': { kind: 'gothic', storeys: 4, storeyH: 3.8, pitch: 1.0 }, // Pendleton: steep roof with dormers
  pendletonwest: { kind: 'concrete', storeys: 5, storeyH: 3.8, roof: 'flat' }, // 2017 addition: board-formed concrete and glass
  '43360021': { kind: 'brickModern', storeys: 3, storeyH: 3.9 }, // Jewett (Paul Rudolph, 1958)
  '43360020': { kind: 'brickModern', storeys: 4, storeyH: 4.0 }, // Davis Museum (Rafael Moneo, 1993)
  '43360060': { kind: 'concrete', storeys: 4, storeyH: 4.27, roof: 'flat', tint: '#9ba4ac' }, // Science Complex: dark zinc shingles, concrete and glass; the addition is 56 ft tall
  mg216432: { kind: 'commercial', storeys: 1, storeyH: 3.6, roof: 'flat' }, // Modular buildings: one storey is a guess from the aerial
  '43360037': { kind: 'concrete', storeys: 4, storeyH: 3.2, tint: '#e6dcc6', plainDoor: true }, // Clapp Library
  '43360017': { kind: 'brickModern', storeys: 3, storeyH: 4.4, roof: 'flat', tint: '#7d5f5c' }, // Lulu Chow Wang Campus Center
  '43360018': { kind: 'brickGeorgian', storeys: 2, storeyH: 6.0, plainDoor: true }, // Alumnae Hall
  '43360026': { kind: 'gothic', storeys: 5, storeyH: 3.3, pitch: 1.1 }, // Tower Court / Claflin / Severance
  '43360013': { kind: 'gothic', storeys: 4, storeyH: 3.2, pitch: 1.1 }, // Cazenove
  '43360014': { kind: 'gothic', storeys: 4, storeyH: 3.2, pitch: 1.1 }, // Beebe
  '43360015': { kind: 'gothic', storeys: 4, storeyH: 3.2, pitch: 1.1 }, // Shafer
  '43360016': { kind: 'gothic', storeys: 4, storeyH: 3.2, pitch: 1.1 }, // Pomeroy
  '43360027': { kind: 'brickGeorgian', storeys: 4, storeyH: 3.1 }, // Munger
  '43360047': { kind: 'gothic', storeys: 4, storeyH: 3.2, pitch: 1.0 }, // Stone-Davis
  '43360045': { kind: 'gothic', storeys: 2, storeyH: 4.2 }, // Billings
  '43360046': { kind: 'concrete', storeys: 1, storeyH: 9, roof: 'gable', pitch: 1.0, tint: '#d9c6a6', roofMat: 1, plainDoor: true }, // Houghton Chapel, stone under red tile
  '43360057': { kind: 'brick70', storeys: 5, storeyH: 3 }, // Bates / Freeman / McAfee
  '43360028': { kind: 'brickModern', storeys: 2, storeyH: 5.5 }, // Keohane Sports Center
  '43360058': { kind: 'concrete', storeys: 1, storeyH: 5, tint: '#f0ece2' }, // Whitin Observatory, white marble
  '43360061': { kind: 'glass', storeys: 1, storeyH: 6, roof: 'flat' }, // Global Flora: curved clear-film greenhouse; height estimated
  '43360019': { kind: 'brick70', storeys: 2, storeyH: 5 },
  '43360034': { kind: 'commercial', storeys: 1, storeyH: 6 },
  '43360035': { kind: 'commercial', storeys: 1, storeyH: 6 },
  '43360036': { kind: 'house', storeys: 2, storeyH: 3.6 },
  '43317011': { kind: 'concrete', storeys: 3, storeyH: 3.1 },
  '43360063': { kind: 'brickModern', storeys: 2, storeyH: 3.8 }, // Kao Health Center (two storeys) and Simpson Cottage
  '43360067': { kind: 'house', storeys: 1, storeyH: 3.4 },
  '43360048': { kind: 'brickModern', storeys: 2, storeyH: 3.6 },
};
