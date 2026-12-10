import list from "../../../data/plants/plants.json";
import type { Plant, PlantGroup } from "@plotlight/recommend";

export const PLANTS = list.plants as Plant[];
export const PLANT_LIST_STATUS = list.status;

export const GROUPS: { id: "all" | PlantGroup | "ornamental"; name: string; match: (g: PlantGroup) => boolean }[] = [
  { id: "all", name: "All", match: () => true },
  { id: "vegetable", name: "Vegetables", match: (g) => g === "vegetable" },
  { id: "herb", name: "Herbs", match: (g) => g === "herb" },
  { id: "fruit", name: "Fruit", match: (g) => g === "fruit" },
  { id: "ornamental", name: "Flowers and shrubs", match: (g) => ["flower", "perennial", "groundcover", "shrub", "tree"].includes(g) },
];
