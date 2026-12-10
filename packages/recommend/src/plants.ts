import type { Drainage, Soil } from "@plotlight/garden-format";

export type PlantGroup = "vegetable" | "herb" | "fruit" | "flower" | "perennial" | "groundcover" | "shrub" | "tree";

export interface Plant {
  id: string;
  name: string;
  scientific: string;
  group: PlantGroup;
  life: "annual" | "perennial";
  sunMinHours: number;
  sunMaxHours: number | null;
  zoneMin: number | null;
  zoneMax: number | null;
  frostTender: boolean;
  daysToHarvest: number | null;
  soils: Soil[];
  drainage: Drainage;
  heightM: number;
  windTolerant: boolean;
  source: string;
}

export interface PlantList {
  license: string;
  status: string;
  plants: Plant[];
}
