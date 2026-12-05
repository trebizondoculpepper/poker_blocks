import { describe, expect, it } from "vite-plus/test";
import { alchemyAsset } from "../../alchemy/assets";
import { loadMaterialDefinitions } from "../../alchemy/catalogue-sources";
import { alchemyFixture } from "../../alchemy/fixture";
import { describeMaterial, describeRecipe, noArtworkText } from "./inspector";
import { explorerView } from "./room";

/**
 * The selected material's artwork in the inspector (#1521; doc/alchemy-explorer.md, "Shared icon
 * resolution and catalogue-scoped artwork"). The fixture source's own configuration gives water a
 * test asset and every other material none.
 */
const { catalogue, definitions } = await loadMaterialDefinitions("fixture");
const { inspector: model } = explorerView(catalogue, undefined, definitions);

describe("the inspector's material artwork (#1521)", () => {
  it("shows a material's icon from its composed definition, captioned with its asset key", () => {
    const swatch = alchemyAsset("fixture-swatch")!;
    expect(describeMaterial(model, "water").artwork).toEqual({
      icon: { url: swatch.url, alt: "Water" },
      label: "fixture-swatch",
    });
  });

  it("says a material without artwork has none, and keeps its metadata", () => {
    const fire = describeMaterial(model, "fire");
    expect(fire.artwork).toEqual({ icon: undefined, label: noArtworkText });
    expect(fire.rows.map(([label]) => label)).toEqual([
      "ID",
      "Generation",
      "Base score",
      "Primary recipe",
    ]);
  });

  it("gives every material artwork or its empty state, whatever the cutoff", () => {
    const { inspector } = explorerView(catalogue, 1, definitions);
    for (const { id } of alchemyFixture.elements)
      expect(describeMaterial(inspector, id).artwork?.label).toBe(
        id === "water" ? "fixture-swatch" : noArtworkText,
      );
  });

  it("leaves the recipe inspector without artwork", () => {
    expect(describeRecipe(model, "fire+water>steam")).not.toHaveProperty("artwork");
  });

  it("shows no material artwork without definitions", () => {
    const { inspector } = explorerView(alchemyFixture, undefined);
    expect(describeMaterial(inspector, "water").artwork).toEqual({
      icon: undefined,
      label: noArtworkText,
    });
  });
});
