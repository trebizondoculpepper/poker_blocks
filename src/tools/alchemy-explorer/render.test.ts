import { describe, expect, it } from "vite-plus/test";
import { alchemyFixture } from "../../alchemy/fixture";
import { generationDepths } from "../../alchemy/generation";
import { buildRecipeGraph } from "../../alchemy/graph";
import { layoutRecipeGraph } from "../../alchemy/layout";
import { elementEdge, renderRecipeGraph, shapes } from "./render";

const graph = buildRecipeGraph(alchemyFixture);
const svg = renderRecipeGraph(
  layoutRecipeGraph(graph, generationDepths(graph, alchemyFixture.starters)),
);
const count = (pattern: RegExp) => svg.match(pattern)?.length ?? 0;

describe("recipe graph renderer (#1502)", () => {
  it("draws one named square per element and one unnamed diamond per recipe", () => {
    expect(count(/<g class="alchemy-element"/g)).toBe(10);
    expect(count(/<rect /g)).toBe(10);
    expect(svg).toContain(">Steam</text>");
    expect(count(/<polygon class="alchemy-recipe"/g)).toBe(8);
  });

  it("draws an arrow per input and per output, and ×2 on a repeated ingredient", () => {
    expect(count(/class="alchemy-input"/g)).toBe(15);
    expect(count(/class="alchemy-output"/g)).toBe(8);
    expect(count(/class="alchemy-repeat"/g)).toBe(1);
    expect(svg).toContain(">×2</text>");
  });

  it("escapes names", () => {
    const named = buildRecipeGraph({
      elements: [{ id: "a", name: `<b>"Tom" & Jerry's</b>` }],
      recipes: [],
      starters: ["a"],
    });
    const markup = renderRecipeGraph(layoutRecipeGraph(named, generationDepths(named, ["a"])));
    expect(markup).not.toContain("<b>");
    expect(markup).toContain("&#60;b&#62;&#34;Tom&#34; &#38; Jerry&#39;s&#60;/b&#62;");
  });

  it("trims arrows to the element rectangle's edge, not a circle of its half-width", () => {
    const edge = elementEdge();
    expect(edge(1, 0)).toBeCloseTo(shapes.elementWidth / 2);
    expect(edge(0, -1)).toBeCloseTo(shapes.elementHeight / 2);
    // A steep diagonal leaves through the top or bottom, well inside the half-width.
    const [ux, uy] = [0.6, -0.8];
    const gap = edge(ux, uy);
    expect(gap).toBeCloseTo(shapes.elementHeight / 2 / 0.8);
    expect(Math.abs(uy * gap)).toBeCloseTo(shapes.elementHeight / 2);
    expect(Math.abs(ux * gap)).toBeLessThanOrEqual(shapes.elementWidth / 2);
  });
});
