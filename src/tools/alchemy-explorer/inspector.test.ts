import { describe, expect, it } from "vite-plus/test";
import { alchemyFixture } from "../../alchemy/fixture";
import { explorerView } from "./room";
import { clampOffset, describeMaterial, describeRecipe, inspectNode } from "./inspector";

const { inspector: model } = explorerView(alchemyFixture, undefined);

/** A stand-in for an SVG node: `closest` finds it by the one attribute it carries. */
const node = (attribute: string, value: string) => {
  const self = {
    getAttribute: (name: string) => (name === attribute ? value : null),
    closest: (selector: string) => (selector === `[${attribute}]` ? self : null),
  };
  return self as unknown as Element;
};

describe("the Explorer's node inspector (#1519)", () => {
  it("shows a starter's values and says it is a starter", () => {
    expect(describeMaterial(model, "water")).toEqual({
      title: "Water",
      rows: [
        ["ID", "water"],
        ["Generation", "0"],
        ["Base score", "1"],
        ["Primary recipe", "starter"],
      ],
      artwork: { icon: undefined, label: "No artwork" },
    });
  });

  it("shows a product's primary recipe, keeping a repeated ingredient", () => {
    expect(describeMaterial(model, "pressure").rows).toContainEqual(["Primary recipe", "Air ×2"]);
    expect(describeMaterial(model, "stone").rows).toEqual([
      ["ID", "stone"],
      ["Generation", "2"],
      ["Base score", "5"],
      ["Primary recipe", "Earth + Pressure"],
    ]);
  });

  it("makes unavailable values explicit for an unreachable material", () => {
    expect(describeMaterial(model, "ghost").rows.slice(1)).toEqual([
      ["Generation", "unreachable"],
      ["Base score", "unreachable"],
      ["Primary recipe", "unreachable"],
    ]);
  });

  it("describes a recipe's ingredients, output and generation", () => {
    expect(describeRecipe(model, "air+air>pressure")).toEqual({
      title: "Recipe",
      rows: [
        ["ID", "air+air>pressure"],
        ["Ingredients", "Air ×2"],
        ["Output", "Pressure"],
        ["Generation", "1"],
      ],
    });
    expect(describeRecipe(model, "ghost+water>ghost").rows).toContainEqual([
      "Generation",
      "unreachable",
    ]);
  });

  it("keeps derived values from the whole graph under a cutoff", () => {
    const { inspector } = explorerView(alchemyFixture, 1);
    expect(describeMaterial(inspector, "spring").rows).toContainEqual(["Base score", "9"]);
  });

  it("finds a material or recipe node by its own attribute, and nothing elsewhere", () => {
    expect(inspectNode(model, node("data-element", "lava"))?.description.title).toBe("Lava");
    expect(
      inspectNode(model, node("data-recipe", "fire+water>steam"))?.description.rows[1],
    ).toEqual(["Ingredients", "Fire + Water"]);
    expect(inspectNode(model, node("data-other", "x"))).toBeUndefined();
    expect(inspectNode(model, null)).toBeUndefined();
  });

  it("keeps a dragged panel inside the Explorer", () => {
    const free = { left: 16, right: 400, up: 500, down: 16 };
    expect(clampOffset([100, -200], free)).toEqual([100, -200]);
    expect(clampOffset([-50, 40], free)).toEqual([-16, 16]);
    expect(clampOffset([900, -900], free)).toEqual([400, -500]);
  });
});
