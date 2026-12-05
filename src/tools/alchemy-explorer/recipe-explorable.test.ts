import { describe, expect, it } from "vite-plus/test";
import { alchemyFixture } from "../../alchemy/fixture";
import { buildProviders, explore, renderExplored, type ExploredObject } from "./explorable";
import { recipeExplanation, recipeProvider } from "./recipe-explorable";
import { explorerView } from "./room";

const { explorable, inspector } = explorerView(alchemyFixture, undefined);
const providers = buildProviders(explorable);
const recipe = providers.get(recipeProvider)!;

describe("the recipe detail view (#1526)", () => {
  it("shows both ingredient slots, the product, its generation and an explanation", () => {
    expect(recipe("fire+water>steam")).toEqual({
      title: "Fire + Water → Steam",
      fields: [
        ["ID", "fire+water>steam"],
        ["Ingredients", "Fire + Water"],
        ["Output", "Steam"],
        ["Generation", "1"],
        ["Explanation", "Fire and Water combine into Steam"],
      ],
      links: [
        { label: "Ingredient", target: { provider: "material", id: "fire" }, multiplicity: 1 },
        { label: "Ingredient", target: { provider: "material", id: "water" }, multiplicity: 1 },
        { label: "Product", target: { provider: "material", id: "steam" }, multiplicity: 1 },
      ],
    });
  });

  it("makes a repeated ingredient's quantity explicit, as one ×2 link", () => {
    expect(recipe("air+air>pressure")!.links[0]).toEqual({
      label: "Ingredient",
      target: { provider: "material", id: "air" },
      multiplicity: 2,
    });
    expect(recipeExplanation(inspector, "air+air>pressure")).toBe("Air ×2 combines into Pressure");
    expect(recipe("air+air>pressure")!.title).toBe("Air ×2 → Pressure");
  });

  it("links back to material pages, which link on to recipes", () => {
    const page = explore({ provider: recipeProvider, id: "earth+pressure>stone" }, 2, providers);
    const pressure = page.links.find(({ title }) => title === "Pressure")!
      .expanded as ExploredObject;
    expect(pressure.entry?.title).toBe("Pressure");
    expect(pressure.links.map(({ title, note }) => [title, note])).toEqual([
      ["Air ×2 → Pressure", ""],
      ["Earth + Pressure → Stone", "already shown"],
    ]);
  });

  it("says an unreachable recipe's generation, and gives an unknown ID a clear empty state", () => {
    expect(recipe("ghost+water>ghost")!.fields).toContainEqual(["Generation", "unreachable"]);
    expect(recipe("water+wine>nothing")).toBeUndefined();
    const html = renderExplored(
      explore({ provider: recipeProvider, id: "water+wine>nothing" }, 2, providers),
      () => "#",
      "/graph",
    );
    expect(html).toContain("recipe water+wine&#62;nothing is not in the catalogue.");
  });
});
