import { describe, expect, it } from "vite-plus/test";
import { alchemyFixture } from "../../alchemy/fixture";
import { buildProviders, explore, renderExplored } from "./explorable";
import { inspectNode } from "./inspector";
import { ingredientTrail, materialProvider } from "./material-explorable";
import { explorerView } from "./room";

const { explorable, inspector } = explorerView(alchemyFixture, 1);
const material = buildProviders(explorable).get(materialProvider)!;

describe("the material detail view (#1525)", () => {
  it("shows a material's derived values and its ingredient trail", () => {
    expect(material("stone")).toMatchObject({
      title: "Stone",
      fields: [
        ["ID", "stone"],
        ["Generation", "2"],
        ["Base score", "5"],
        ["Primary recipe", "Earth + Pressure"],
        ["Ingredient trail", "Stone = Earth + Pressure; Pressure = Air ×2"],
      ],
    });
  });

  it("walks the trail depth first down to the starters, each material once", () => {
    expect(ingredientTrail(inspector, "spring")).toBe(
      "Spring = Steam + Stone; Steam = Fire + Water; Stone = Earth + Pressure; Pressure = Air ×2",
    );
    expect(ingredientTrail(inspector, "water")).toBe("starter");
    expect(ingredientTrail(inspector, "ghost")).toBe("unreachable");
  });

  it("links the recipes that make it, then the recipes it is used in, in catalogue order", () => {
    expect(material("steam")!.links).toEqual([
      { label: "Made by", target: { provider: "recipe", id: "fire+water>steam" }, multiplicity: 1 },
      { label: "Made by", target: { provider: "recipe", id: "lava+water>steam" }, multiplicity: 1 },
      {
        label: "Used in",
        target: { provider: "recipe", id: "steam+stone>spring" },
        multiplicity: 1,
      },
    ]);
  });

  it("lists a starter with no producers and an unreachable material explicitly", () => {
    expect(material("air")!.links.map(({ label }) => label)).toEqual(["Used in"]);
    expect(material("ghost")!.fields).toContainEqual(["Ingredient trail", "unreachable"]);
  });

  it("knows only catalogue materials", () => {
    expect(material("unobtainium")).toBeUndefined();
    const page = renderExplored(
      explore({ provider: materialProvider, id: "unobtainium" }, 2, buildProviders(explorable)),
      () => "#",
      "/graph",
    );
    expect(page).toContain("is not in the catalogue");
  });

  it("gives a selected material or recipe node its detail page address", () => {
    const node = (attribute: string, value: string) => {
      const self = {
        getAttribute: (name: string) => (name === attribute ? value : null),
        closest: (selector: string) => (selector === `[${attribute}]` ? self : null),
      };
      return self as unknown as Element;
    };
    expect(inspectNode(inspector, node("data-element", "lava"))?.address).toEqual({
      provider: "material",
      id: "lava",
    });
    expect(inspectNode(inspector, node("data-recipe", "fire+water>steam"))?.address).toEqual({
      provider: "recipe",
      id: "fire+water>steam",
    });
  });
});
