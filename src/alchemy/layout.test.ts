import { describe, expect, it } from "vite-plus/test";
import { alchemyFixture } from "./fixture";
import { generationDepths, withinCutoff } from "./generation";
import { buildRecipeGraph, subgraph } from "./graph";
import { layoutRecipeGraph, layoutSpacing } from "./layout";

const graph = buildRecipeGraph(alchemyFixture);
const depths = generationDepths(graph, alchemyFixture.starters);
const layout = layoutRecipeGraph(graph, depths);
const xOf = (id: string) =>
  [...layout.elements, ...layout.recipes].find((placed) => placed.id === id)!.x;
const column = (generation: number) => layoutSpacing.margin + generation * layoutSpacing.generation;

describe("recipe graph layout (#1502)", () => {
  it("places each element in its generation's column, unreachable ones last", () => {
    expect(xOf("water")).toBe(column(0));
    expect(xOf("steam")).toBe(column(1));
    expect(xOf("stone")).toBe(column(2));
    expect(xOf("spring")).toBe(column(3));
    // The deepest generation is the recipe spring + water → stone, at 4.
    expect(xOf("ghost")).toBe(column(5));
  });

  it("places each recipe half a column before its own generation", () => {
    expect(xOf("fire+water>steam")).toBe(column(0.5));
    expect(xOf("lava+water>steam")).toBe(column(1.5));
    expect(xOf("ghost+water>ghost")).toBe(column(4.5));
  });

  it("gives every element and recipe its own point, and an arrow per edge", () => {
    const points = [...layout.elements, ...layout.recipes].map(({ x, y }) => `${x},${y}`);
    expect(new Set(points).size).toBe(points.length);
    expect(layout.inputArrows).toHaveLength(graph.inputEdges.length);
    expect(layout.outputArrows).toHaveLength(graph.outputEdges.length);
    expect(layout.inputArrows.filter(({ multiplicity }) => multiplicity === 2)).toHaveLength(1);
  });

  it("orders a column by the barycentre of its placed neighbours", () => {
    // pressure (from air, the last starter) sits below steam (from fire and water).
    const y = (id: string) => layout.elements.find((placed) => placed.id === id)!.y;
    expect(y("steam")).toBeLessThan(y("pressure"));
  });

  it("is deterministic and contains every shape", () => {
    expect(layoutRecipeGraph(graph, depths)).toEqual(layout);
    for (const { x, y } of [...layout.elements, ...layout.recipes]) {
      expect(x).toBeLessThanOrEqual(layout.width);
      expect(y).toBeLessThanOrEqual(layout.height);
    }
  });

  it("lays out a cutoff's subgraph with only its edges", () => {
    const { elements, recipes } = withinCutoff(graph, depths, 2);
    const cut = subgraph(graph, elements, recipes);
    expect(cut.elements).toHaveLength(8);
    expect(cut.recipes).toHaveLength(5);
    expect(cut.outputEdges).toHaveLength(5);
    const cutLayout = layoutRecipeGraph(cut, depths);
    expect(cutLayout.elements.map(({ id }) => id)).not.toContain("spring");
  });
});
