import { describe, expect, it } from "vite-plus/test";
import { alchemyFixture } from "./fixture";
import { generationDepths } from "./generation";
import { buildRecipeGraph } from "./graph";
import { materialMetadata, recipeParts } from "./metadata";
import type { Catalogue } from "./records";

const lookup = (catalogue: Catalogue) => {
  const graph = buildRecipeGraph(catalogue);
  return materialMetadata(graph, catalogue.starters, generationDepths(graph, catalogue.starters));
};
const metadata = lookup(alchemyFixture);

describe("derived material metadata (#1519)", () => {
  it("gives every starter base score 1 and no primary recipe", () => {
    for (const starter of ["water", "fire", "earth", "air"])
      expect(metadata.get(starter)).toEqual({
        reachable: true,
        generation: 0,
        baseScore: 1,
        primaryRecipe: undefined,
      });
  });

  it("keys one entry per material, in graph order", () => {
    expect([...metadata.keys()]).toEqual(alchemyFixture.elements.map(({ id }) => id));
  });

  it("matches the documented fixture values", () => {
    const scores = Object.fromEntries(
      [...metadata].map(([id, entry]) => [id, entry.reachable ? entry.baseScore : "unreachable"]),
    );
    expect(scores).toEqual({
      water: 1,
      fire: 1,
      earth: 1,
      air: 1,
      steam: 3,
      lava: 3,
      pressure: 3,
      stone: 5,
      spring: 9,
      ghost: "unreachable",
    });
  });

  it("only considers recipes that attain the minimum generation", () => {
    // lava + water would score 5 but has generation 2, above steam's 1.
    expect(metadata.get("steam")).toMatchObject({
      generation: 1,
      primaryRecipe: "fire+water>steam",
    });
  });

  it("counts a repeated ingredient twice", () => {
    expect(metadata.get("pressure")).toMatchObject({
      baseScore: 3,
      primaryRecipe: "air+air>pressure",
    });
  });

  it("keeps a cycle from changing a material reached from outside", () => {
    expect(metadata.get("stone")).toMatchObject({
      generation: 2,
      baseScore: 5,
      primaryRecipe: "earth+pressure>stone",
    });
    expect(metadata.get("spring")).toMatchObject({ generation: 3, baseScore: 9 });
  });

  it("reports an unreachable material explicitly, never as a number", () => {
    expect(metadata.get("ghost")).toEqual({ reachable: false });
  });

  it("picks the lowest score among equal-generation recipes", () => {
    // Add a second generation-2 route to stone that scores higher than the existing one.
    const catalogue: Catalogue = {
      ...alchemyFixture,
      recipes: [
        ...alchemyFixture.recipes,
        { id: "lava+steam>stone", inputs: ["lava", "steam"], output: "stone" },
      ],
    };
    // lava + steam scores 3 + 3 + 1 = 7, earth + pressure scores 5: the lower wins.
    expect(lookup(catalogue).get("stone")).toMatchObject({
      generation: 2,
      baseScore: 5,
      primaryRecipe: "earth+pressure>stone",
    });
  });

  it("breaks an equal score by ascending recipe ID", () => {
    const catalogue: Catalogue = {
      ...alchemyFixture,
      recipes: [
        ...alchemyFixture.recipes,
        { id: "a-air+fire>steam", inputs: ["air", "fire"], output: "steam" },
      ],
    };
    // Both steam recipes are generation 1 and score 3; "a-air+fire>steam" sorts first.
    expect(lookup(catalogue).get("steam")).toMatchObject({
      baseScore: 3,
      primaryRecipe: "a-air+fire>steam",
    });
  });

  it("keeps a starter at 1 even when a recipe produces it", () => {
    const catalogue: Catalogue = {
      ...alchemyFixture,
      recipes: [
        ...alchemyFixture.recipes,
        { id: "earth+steam>water", inputs: ["earth", "steam"], output: "water" },
      ],
    };
    expect(lookup(catalogue).get("water")).toMatchObject({
      baseScore: 1,
      primaryRecipe: undefined,
    });
  });

  it("lists each recipe's ingredients with multiplicity and its output", () => {
    const parts = recipeParts(buildRecipeGraph(alchemyFixture));
    expect(parts.get("air+air>pressure")).toEqual({
      inputs: [{ id: "air", multiplicity: 2 }],
      output: "pressure",
    });
    expect(parts.get("fire+water>steam")?.inputs.map(({ id }) => id)).toEqual(["fire", "water"]);
  });
});
