export type Kingdom = 'Plantae' | 'Fungi' | 'Animalia';

export type ViewMode = 'full' | 'cutaway';

export type SceneMode = 'organism' | 'cell';

export interface Hotspot {
  id: string;
  label: string;
  scientificTerm: string;
  position: [number, number, number];
  visibleIn: ViewMode[];
  role: string;
  funFact: string;
  hasCellLink: boolean;
  meshId?: string;
}

export interface OrganismModelConfig {
  url: string;
  scale: number;
  rotation: [number, number, number];
  offset: [number, number, number];
  cutawayMode: 'clip-and-internal' | 'mesh-hide';
  cutawayMeshNames: string[];
  clipAxis: 'x' | 'y' | 'z';
}

export interface CellModelConfig {
  id: string;
  title: string;
  description: string;
  url: string;
  scale: number;
  hotspots: Hotspot[];
}

export interface SpeciesEntry {
  id: string;
  kingdom: Kingdom;
  commonName: string;
  scientificName: string;
  summary: string;
  habitat: string;
  edibilityOrNotes: string;
  accentColor: string;
  organismModel: OrganismModelConfig;
  hotspots: Hotspot[];
  cellModel: CellModelConfig;
}
