import { describe, expect, it } from "vite-plus/test";
import { alchemyFixture } from "../../alchemy/fixture";
import { buildRecipeGraph } from "../../alchemy/graph";
import { Registry } from "../../core/registry";
import {
  buildProviders,
  explore,
  explorableProviders,
  renderExplored,
  routeHref,
  routeOf,
  type ExplorableAddress,
  type ExplorableProviderFactory,
  type ExploredObject,
} from "./explorable";
import { explorerView } from "./room";

/**
 * Fixture providers standing in for the material and recipe views (#1525, #1526), which bring the
 * real ones. They read the same model the page builds them from.
 */
const fixtureProviders = new Registry<ExplorableProviderFactory>("fixture explorable provider");
fixtureProviders.register("material", ({ derived }) => (id) => {
  const name = derived.names.get(id);
  if (name === undefined) return undefined;
  const recipes = [...derived.recipes];
  return {
    title: name,
    fields: [["ID", id]],
    links: [
      ...recipes
        .filter(([, { output }]) => output === id)
        .map(([recipe]) => ({ label: "Made by", target: { provider: "recipe", id: recipe } })),
      ...recipes
        .filter(([, { inputs }]) => inputs.some((input) => input.id === id))
        .map(([recipe]) => ({ label: "Used in", target: { provider: "recipe", id: recipe } })),
    ].map((link) => ({ ...link, multiplicity: 1 })),
  };
});
fixtureProviders.register("recipe", ({ derived }) => (id) => {
  const parts = derived.recipes.get(id);
  if (!parts) return undefined;
  return {
    title: id,
    fields: [],
    links: [
      ...parts.inputs.map(({ id: input, multiplicity }) => ({
        label: "Ingredient",
        target: { provider: "material", id: input },
        multiplicity,
      })),
      { label: "Product", target: { provider: "material", id: parts.output }, multiplicity: 1 },
    ],
  };
});

const { explorable } = explorerView(alchemyFixture, 1);
const providers = buildProviders(explorable, fixtureProviders);
const material = (id: string): ExplorableAddress => ({ provider: "material", id });
const recipe = (id: string): ExplorableAddress => ({ provider: "recipe", id });

/** Each link as "label title (note)", with its expanded object's links indented below it. */
const outline = (object: ExploredObject, indent = ""): string[] =>
  object.links.flatMap((link) => [
    `${indent}${link.label} ${link.title}${link.multiplicity > 1 ? ` ×${link.multiplicity}` : ""}${link.note ? ` (${link.note})` : ""}`,
    ...(link.expanded ? outline(link.expanded, `${indent}  `) : []),
  ]);

describe("Explorable objects and the shared detail page (#1528)", () => {
  it("builds every registered provider from the whole loaded catalogue, whatever the cutoff", () => {
    expect([...providers.keys()]).toEqual(["material", "recipe"]);
    // spring is beyond cutoff 1 but still described.
    expect(providers.get("material")!("spring")?.title).toBe("Spring");
    expect(explorable.graph).toEqual(buildRecipeGraph(alchemyFixture));
  });

  it("registers the material view's provider; the recipe view (#1526) adds its own", () => {
    expect(explorableProviders.names()).toEqual(["material"]);
  });

  it("expands to depth two by default, breadth first, each address once", () => {
    const page = explore(material("steam"), 2, providers);
    expect(page.entry?.title).toBe("Steam");
    expect(outline(page)).toEqual([
      "Made by fire+water>steam",
      "  Ingredient Fire",
      "  Ingredient Water",
      "  Product Steam (already shown)",
      "Made by lava+water>steam",
      "  Ingredient Lava",
      "  Ingredient Water",
      "  Product Steam (already shown)",
      "Used in steam+stone>spring",
      "  Ingredient Steam (already shown)",
      "  Ingredient Stone",
      "  Product Spring",
    ]);
  });

  it("expands an address only at its first and shallowest appearance", () => {
    const page = explore(material("steam"), 3, providers);
    const water = page.links[0].expanded!.links[1];
    expect(water.expanded?.depth).toBe(2);
    // The second reference to water, under the other steam recipe, is not expanded again.
    const again = page.links[1].expanded!.links[1];
    expect(again).toMatchObject({ title: "Water", note: "already shown", expanded: undefined });
    // Water's own recipes are listed at depth three, by title only.
    expect(outline(water.expanded!)).toContain("Used in ghost+water>ghost");
  });

  it("follows a cycle back to the root without expanding it again", () => {
    // stone is made by spring + water, whose product is stone: the root again.
    const page = explore(material("stone"), 4, providers);
    const made = page.links.find(({ title }) => title === "spring+water>stone")!.expanded!;
    const back = made.links.find(({ label }) => label === "Product")!;
    expect(back).toMatchObject({ title: "Stone", note: "already shown", expanded: undefined });
  });

  it("shows a repeated ingredient as one link ×2", () => {
    expect(outline(explore(recipe("air+air>pressure"), 1, providers))).toEqual([
      "Ingredient Air ×2",
      "Product Pressure",
    ]);
  });

  it("lists objects at the depth limit by title without expanding them", () => {
    const page = explore(recipe("fire+water>steam"), 1, providers);
    expect(page.links.map(({ expanded }) => expanded)).toEqual([undefined, undefined, undefined]);
    expect(page.links.map(({ title }) => title)).toEqual(["Fire", "Water", "Steam"]);
  });

  it("reports an unknown root, or a root with no such provider, explicitly", () => {
    for (const address of [material("unobtainium"), { provider: "nowhere", id: "steam" }]) {
      const page = explore(address, 2, providers);
      expect(page).toMatchObject({ entry: undefined, links: [] });
      expect(renderExplored(page, () => "#", "/graph")).toContain("is not in the catalogue");
    }
  });

  it("lists an unknown link target as unknown and doesn't expand it", () => {
    const broken = new Map(providers).set("broken", () => ({
      title: "Broken",
      fields: [],
      links: [{ label: "Points at", target: material("nothing"), multiplicity: 1 }],
    }));
    expect(outline(explore({ provider: "broken", id: "x" }, 2, broken))).toEqual([
      "Points at nothing (not in the catalogue)",
    ]);
  });

  it("renders fields, labelled links to each object's own page and the way back", () => {
    const href = (address: ExplorableAddress) =>
      routeHref(new URL("https://example.test/?mode=dev23"), { address, depth: 2 });
    const html = renderExplored(explore(recipe("air+air>pressure"), 2, providers), href, "/back");
    expect(html).toContain('href="/back" data-explore-graph');
    expect(html).toContain(
      '<a href="https://example.test/?mode=dev23&#38;explore=material&#38;id=air" data-explore-open>Air</a> ×2',
    );
    expect(html).toContain("<dt>ID</dt><dd>air</dd>");
  });

  it("escapes what providers and URLs supply", () => {
    const html = renderExplored(explore(material("<b>"), 2, providers), () => "#", "?a=1&b=2");
    expect(html).toContain("material &#60;b&#62; is not in the catalogue");
    expect(html).toContain('href="?a=1&#38;b=2"');
  });

  it("reads and writes only the Explorer's own route parameters", () => {
    const base = new URL("https://example.test/?mode=dev23&room=x");
    expect(routeOf(base)).toBeUndefined();
    const link = routeHref(base, { address: recipe("air+air>pressure"), depth: 3 });
    expect(link).toBe(
      "https://example.test/?mode=dev23&room=x&explore=recipe&id=air%2Bair%3Epressure&depth=3",
    );
    expect(routeOf(new URL(link))).toEqual({ address: recipe("air+air>pressure"), depth: 3 });
    expect(routeHref(new URL(link), undefined)).toBe(base.href);
  });

  it("defaults a missing or invalid depth to two and keeps a requested one in range", () => {
    const depthOf = (query: string) =>
      routeOf(new URL(`https://example.test/?explore=material&id=air${query}`))?.depth;
    expect(depthOf("")).toBe(2);
    expect(depthOf("&depth=deep")).toBe(2);
    expect(depthOf("&depth=0")).toBe(1);
    expect(depthOf("&depth=99")).toBe(5);
  });
});
