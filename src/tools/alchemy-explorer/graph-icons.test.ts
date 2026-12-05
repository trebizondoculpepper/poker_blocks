import { describe, expect, it } from "vite-plus/test";
import { alchemyAsset } from "../../alchemy/assets";
import { loadMaterialDefinitions } from "../../alchemy/catalogue-sources";
import { generationDepths } from "../../alchemy/generation";
import { layoutRecipeGraph } from "../../alchemy/layout";
import { escape, renderRecipeGraph } from "./render";
import { explorerView } from "./room";

/**
 * Material icons on the graph's squares (#1524; doc/alchemy-explorer.md, "Shared icon resolution
 * and catalogue-scoped artwork"). The fixture source's configuration maps water to a test asset
 * and every other material to none.
 */
const { catalogue, definitions } = await loadMaterialDefinitions("fixture");
const { graph, inspector } = explorerView(catalogue, undefined, definitions);
const layout = layoutRecipeGraph(graph, generationDepths(graph, catalogue.starters));
const svg = renderRecipeGraph(layout, (id) => inspector.icons.get(id));
const square = (id: string) =>
  svg.match(new RegExp(`<g class="alchemy-element" data-element="${id}"[^]*?</g>`))![0];

describe("material icons on the graph (#1524)", () => {
  it("draws a material's icon inside its square, from the shared resolver", () => {
    const water = square("water");
    expect(water).toContain(
      `<image class="alchemy-element-icon" href="${escape(alchemyAsset("fixture-swatch")!.url)}"`,
    );
    // Its name, accessible label and focus stay.
    expect(water).toContain('aria-label="Material Water"');
    expect(water).toContain('tabindex="0"');
    expect(water).toMatch(/<text [^>]*>Water<\/text>/);
  });

  it("keeps the icon inside the square and the name clear of it", () => {
    const water = square("water");
    const number = (pattern: RegExp) => Number(water.match(pattern)![1]);
    const rect = { x: number(/<rect x="([\d.]+)"/), w: number(/<rect [^>]*width="([\d.]+)"/) };
    const icon = {
      x: number(/<image [^>]*x="([\d.]+)"/),
      w: number(/<image [^>]*width="([\d.]+)"/),
    };
    expect(icon.x).toBeGreaterThan(rect.x);
    expect(icon.x + icon.w).toBeLessThan(number(/<text x="([\d.]+)"/));
  });

  it("leaves a material without artwork a labelled square, exactly as before", () => {
    const plain = renderRecipeGraph(layout);
    const fire = square("fire");
    expect(fire).not.toContain("<image");
    expect(plain).toContain(fire);
  });

  it("leaves recipe diamonds as they were", () => {
    const diamonds = (markup: string) =>
      markup.match(/<polygon class="alchemy-recipe"[^]*?<\/polygon>/g);
    expect(diamonds(svg)).toEqual(diamonds(renderRecipeGraph(layout)));
  });

  it("draws no icons unless given them", () => {
    expect(renderRecipeGraph(layout)).not.toContain("<image");
  });

  it("escapes an icon's URL", () => {
    const markup = renderRecipeGraph(layout, () => ({ url: 'x"/><script>' }));
    expect(markup).not.toContain("<script>");
    expect(markup).toContain('href="x&#34;/&#62;&#60;script&#62;"');
  });
});
