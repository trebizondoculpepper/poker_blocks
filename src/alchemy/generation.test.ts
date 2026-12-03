import { describe, expect, it } from "vite-plus/test";
import { alchemyFixture } from "./fixture";
import { defaultGenerationCutoff, generationDepths, withinCutoff } from "./generation";
import { buildRecipeGraph } from "./graph";
import type { Catalogue } from "./records";

const graph = buildRecipeGraph(alchemyFixture);
const depths = generationDepths(graph, alchemyFixture.starters);
const generationOf = (id: string) => depths.elements.get(id);

describe("generation depth (#1501)", () => {
  it("gives the starters generation 0 and every element an explicit generation", () => {
    for (const starter of ["water", "fire", "earth", "air"])
      expect(generationOf(starter)).toEqual({ reachable: true, generation: 0 });
    expect([...depths.elements.keys()]).toEqual(graph.elements.map(({ id }) => id));
    expect([...depths.recipes.keys()]).toEqual(graph.recipes.map(({ id }) => id));
  });

  it("takes the minimum across recipes for one result", () => {
    // water + fire gives 1; lava + water gives 2.
    expect(generationOf("steam")).toEqual({ reachable: true, generation: 1 });
    expect(depths.recipes.get("lava+water>steam")).toEqual({ reachable: true, generation: 2 });
  });

  it("counts a repeated ingredient once", () => {
    expect(generationOf("pressure")).toEqual({ reachable: true, generation: 1 });
  });

  it("handles a cycle reached from outside", () => {
    expect(generationOf("stone")).toEqual({ reachable: true, generation: 2 });
    expect(generationOf("spring")).toEqual({ reachable: true, generation: 3 });
    expect(depths.recipes.get("spring+water>stone")).toEqual({ reachable: true, generation: 4 });
  });

  it("reports a closed cycle as unreachable, never as a number", () => {
    expect(generationOf("ghost")).toEqual({ reachable: false });
    expect(depths.recipes.get("ghost+water>ghost")).toEqual({ reachable: false });
  });

  it("keeps a starter at 0 even when a recipe produces it", () => {
    const catalogue: Catalogue = {
      ...alchemyFixture,
      recipes: [
        ...alchemyFixture.recipes,
        { id: "earth+steam>water", inputs: ["earth", "steam"], output: "water" },
      ],
    };
    const own = generationDepths(buildRecipeGraph(catalogue), catalogue.starters);
    expect(own.elements.get("water")).toEqual({ reachable: true, generation: 0 });
    expect(own.recipes.get("earth+steam>water")).toEqual({ reachable: true, generation: 2 });
  });

  it("finds nothing reachable without starters", () => {
    const none = generationDepths(graph, []);
    expect([...none.elements.values()].every(({ reachable }) => !reachable)).toBe(true);
  });
});

describe("generation cutoff (#1501)", () => {
  it("starts at six", () => {
    expect(defaultGenerationCutoff).toBe(6);
  });

  it("keeps elements and recipes up to the cutoff and reports the counts", () => {
    const selection = withinCutoff(graph, depths, 2);
    expect(selection.elements).toEqual([
      "water",
      "fire",
      "earth",
      "air",
      "steam",
      "lava",
      "pressure",
      "stone",
    ]);
    expect(selection.recipes).toEqual([
      "fire+water>steam",
      "earth+fire>lava",
      "lava+water>steam",
      "air+air>pressure",
      "earth+pressure>stone",
    ]);
    expect(selection.counts).toEqual({
      elementsByGeneration: [4, 3, 1],
      elementsKept: 8,
      elementsBeyondCutoff: 1,
      unreachableElements: 1,
      recipesKept: 5,
      recipesDropped: 3,
    });
  });

  it("never keeps a recipe whose output it drops", () => {
    for (const cutoff of [0, 1, 2, 3, 4, defaultGenerationCutoff]) {
      const selection = withinCutoff(graph, depths, cutoff);
      const kept = new Set(selection.elements);
      for (const { from, to } of graph.outputEdges)
        if (selection.recipes.includes(from)) expect(kept.has(to)).toBe(true);
    }
  });

  it("keeps everything reachable at a generous cutoff, never the unreachable", () => {
    const selection = withinCutoff(graph, depths, defaultGenerationCutoff);
    expect(selection.elements).not.toContain("ghost");
    expect(selection.counts.elementsKept).toBe(9);
    expect(selection.counts.recipesDropped).toBe(1);
  });
});
