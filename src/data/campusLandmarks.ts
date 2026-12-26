import type { LandmarkData, Vec2 } from '../types';
import { INTERIORS } from './interiors';

/** Places on the Babson and Wellesley campuses that are worth finding and are not an enterable building. */
const OUTDOORS: LandmarkData[] = [
  {
    id: 'galen_stone_tower', name: 'Galen Stone Tower', shortName: 'Galen Stone Tower', category: 'Wellesley landmark', campus: 'wellesley',
    position: [-3433, 29], spawn: [-3472, 30], radius: 26,
    tagline: 'The 182 ft bell tower over Green Hall.',
    description: 'The tower rises over Green Hall. The height, 182 ft from the ground to the highest finial, is published; the stonework here is simplified.',
    funFact: 'The climb starts from the first floor of Green Hall. It is not open in this game.',
  },
  {
    id: 'babson_globe', name: 'Babson World Globe', shortName: 'World Globe', category: 'Babson landmark', campus: 'babson',
    position: [0, 0], spawn: [0, 0], radius: 24,
    tagline: 'A 28 ft steel globe in Kerry Murphy Healey Park.',
    description: 'The globe dates from 1955 and was restored in 1993. It moved here, by College Drive, when the park opened in 2019. It is drawn at its published 28 ft across, tilted 23.5 degrees.',
    funFact: 'The land and sea on it are a simplified painting of ours, not a copy of the real artwork.',
  },
];

/** The enterable buildings (at their doors) plus the outdoor sights. `doorOf` finds where a building's door is. */
export function campusLandmarks(doorOf: (id: string) => { out: Vec2; how: string } | null, globe: Vec2 | null): LandmarkData[] {
  const list: LandmarkData[] = [];
  for (const s of INTERIORS) {
    if (s.campus === 'olin') continue;
    const d = doorOf(s.id);
    if (!d) continue;
    const college = s.campus === 'babson' ? 'Babson' : 'Wellesley';
    list.push({
      id: `b${s.id}`, name: s.name, shortName: s.name.replace(/ \(.*\)$/, ''), category: `${college} building`, campus: s.campus,
      position: d.out, spawn: d.out, radius: 13,
      tagline: s.note.split('. ')[0].replace(/\.$/, '') + '.',
      description: s.note,
      funFact: `${d.how} You can go in: the rooms come from sources, the layout is a sketch.`,
    });
  }
  for (const o of OUTDOORS) {
    if (o.id === 'babson_globe') {
      if (globe) list.push({ ...o, position: globe, spawn: [globe[0] + 12, globe[1] + 6] });
    } else list.push(o);
  }
  return list;
}
