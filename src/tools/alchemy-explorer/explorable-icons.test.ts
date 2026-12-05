import { describe, expect, it } from "vite-plus/test";
import { alchemyAsset } from "../../alchemy/assets";
import { loadMaterialDefinitions } from "../../alchemy/catalogue-sources";
import { composeMaterialDefinitions } from "../../alchemy/material-definitions";
import { buildProviders, explore, renderExplored, type ExplorableProviders } from "./explorable";
import { materialProvider } from "./material-explorable";
import { recipeProvider } from "./recipe-explorable";
import { explorerView } from "./room";

/**
 * Icons on the shared detail page (#1536; doc/alchemy-explorer.md, "Explorable icons"). The
 * fixture source's own configuration gives water a test asset and every other material none.
 */
const { catalogue, definitions } = await loadMaterialDefinitions("fixture");
const providers = buildProviders(explorerView(catalogue, undefined, definitions).explorable);
const page = (provider: string, id: string, from: ExplorableProviders = providers) =>
  renderExplored(explore({ provider, id }, 2, from), () => "#", "/graph");

describe("Explorable icons on the detail page (#1536)", () => {
  it("gives a material with artwork its icon, from the shared resolver", () => {
    const swatch = alchemyAsset("fixture-swatch")!;
    expect(providers.get(materialProvider)!("water")!.icon).toEqual({
      url: swatch.url,
      alt: "Water",
    });
  });

  it("draws the icon beside the root's title, with its alt text", () => {
    const html = page(materialProvider, "water");
    expect(html).toMatch(
      /<h2><img class="alchemy-detail-icon" src="[^"]+" alt="Water">Water<\/h2>/,
    );
  });

  it("keeps a material without artwork as its text title", () => {
    expect(providers.get(materialProvider)!("fire")).not.toHaveProperty("icon");
    expect(page(materialProvider, "fire")).toContain("<h2>Fire</h2>");
  });

  it("sets no icon for a recipe", () => {
    expect(providers.get(recipeProvider)!("fire+water>steam")).not.toHaveProperty("icon");
    expect(page(recipeProvider, "fire+water>steam")).not.toContain("<img");
  });

  it("draws icons only for the root, not for linked objects", () => {
    // Water is linked from steam's recipes, two steps away, and is listed by title.
    expect(page(materialProvider, "steam")).not.toContain("<img");
  });

  it("escapes what an icon supplies", () => {
    const hostile = new Map(providers).set("hostile", () => ({
      title: "Odd",
      fields: [],
      links: [],
      icon: { url: 'x" onerror="alert(1)', alt: "<b>" },
    }));
    const html = page("hostile", "x", hostile);
    expect(html).toContain('src="x&#34; onerror=&#34;alert(1)" alt="&#60;b&#62;"');
  });

  it("never lets an unknown asset key reach a page: loading refuses it", () => {
    // Invalid keys are a load error (#1540), so the renderer has no case for them.
    const refused = composeMaterialDefinitions(catalogue, [
      { id: "fire", artwork: { provider: "image", config: { asset: "no-such-file" } } },
    ]);
    expect(refused).toEqual({ valid: false, problems: ["fire: unknown asset no-such-file"] });
  });
});
