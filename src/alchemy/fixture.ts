/**
 * The small hand-written catalogue every Alchemy query is verified on before the real catalogue
 * is loaded (doc/alchemy-explorer.md, "The fixture"). Generic elemental ideas chosen for the
 * tests, not taken from any catalogue. It covers an ordinary recipe, two routes to one result
 * (steam), a repeated ingredient (air + air), a reachable cycle (stone and spring) and an element
 * no starter reaches (ghost).
 */
import type { Catalogue, ElementId, RecipeRecord } from "./records";

const recipe = (first: ElementId, second: ElementId, output: ElementId): RecipeRecord => ({
  id: `${first}+${second}>${output}`,
  inputs: [first, second],
  output,
});

export const alchemyFixture: Catalogue = {
  elements: [
    { id: "water", name: "Water" },
    { id: "fire", name: "Fire" },
    { id: "earth", name: "Earth" },
    { id: "air", name: "Air" },
    { id: "steam", name: "Steam" },
    { id: "lava", name: "Lava" },
    { id: "pressure", name: "Pressure" },
    { id: "stone", name: "Stone" },
    { id: "spring", name: "Spring" },
    { id: "ghost", name: "Ghost" },
  ],
  recipes: [
    recipe("fire", "water", "steam"),
    recipe("earth", "fire", "lava"),
    recipe("lava", "water", "steam"),
    recipe("air", "air", "pressure"),
    recipe("earth", "pressure", "stone"),
    recipe("steam", "stone", "spring"),
    recipe("spring", "water", "stone"),
    recipe("ghost", "water", "ghost"),
  ],
  starters: ["water", "fire", "earth", "air"],
};
