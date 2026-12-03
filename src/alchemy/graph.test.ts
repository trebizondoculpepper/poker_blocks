import { describe, expect, it } from "vite-plus/test";
import { alchemyFixture } from "./fixture";
import { buildRecipeGraph } from "./graph";

const graph = buildRecipeGraph(alchemyFixture);

describe("recipe graph projection (#1500)", () => {
  it("has one element vertex per element and one unnamed junction per recipe", () => {
    expect(graph.elements).toHaveLength(10);
    expect(graph.recipes).toHaveLength(8);
    expect(graph.elements[0]).toEqual({ id: "water", name: "Water" });
    expect(Object.keys(graph.recipes[0])).toEqual(["id"]);
  });

  it("draws a repeated ingredient as one input edge of multiplicity 2", () => {
    expect(graph.inputEdges.filter(({ to }) => to === "air+air>pressure")).toEqual([
      { from: "air", to: "air+air>pressure", multiplicity: 2 },
    ]);
    expect(graph.inputEdges.filter(({ multiplicity }) => multiplicity === 2)).toHaveLength(1);
    expect(graph.inputEdges).toHaveLength(15);
  });

  it("keeps separate recipes for one output as separate junctions", () => {
    expect(graph.outputEdges.filter(({ to }) => to === "steam").map(({ from }) => from)).toEqual([
      "fire+water>steam",
      "lava+water>steam",
    ]);
  });

  it("gives every recipe exactly one output edge, including a cycle and a self-producing recipe", () => {
    expect(graph.outputEdges).toHaveLength(graph.recipes.length);
    expect(graph.outputEdges).toContainEqual({ from: "spring+water>stone", to: "stone" });
    expect(graph.inputEdges).toContainEqual({
      from: "ghost",
      to: "ghost+water>ghost",
      multiplicity: 1,
    });
  });

  it("is immutable and deterministic", () => {
    expect(Object.isFrozen(graph)).toBe(true);
    expect(Object.isFrozen(graph.inputEdges[0])).toBe(true);
    expect(buildRecipeGraph(alchemyFixture)).toEqual(graph);
  });
});
