import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import {
  compareWithWiki,
  elementId,
  formatReport,
  normalizeCatalogue,
  parseWikiElements,
  type RawCatalogue,
} from "./alchemy-normalize.ts";

/**
 * The tiny raw-format fixture (#1498): a repeated ingredient (air + air), two recipes for one
 * result (steam, one through a second raw id of the same name), a reversed duplicate, a pair with
 * two outputs, an unresolved reference and a malformed recipe.
 */
const fixture = JSON.parse(
  readFileSync(join(import.meta.dirname, "fixtures", "alchemy-raw-catalogue.json"), "utf8"),
) as RawCatalogue;
const starters = ["air", "earth", "fire", "water"];
const { catalogue, findings } = normalizeCatalogue(fixture, starters);
const recipeIds = catalogue.recipes.map(({ id }) => id);

const wikitext = [
  "{{Long}}",
  "=== Starting elements ===",
  "|{{Icon|air}}",
  "|Available from the start",
  "|{{Icon|water}}",
  "* {{Icon|fire}} + {{Icon|ice}}",
  "=== Tier 1 elements ===",
  "|{{Icon|Steam}} || {{RecipesT|water|fire|air|fire}}",
  "|{{Icon|Wild animal}} (FE) || {{RecipesT|earth|life}}",
].join("\n");

describe("Alchemy catalogue normalization (#1498)", () => {
  it("derives stable element ids from names", () => {
    expect(elementId("Wild animal")).toBe("wild-animal");
    expect(elementId("jack-o'-lantern")).toBe("jack-o-lantern");
    expect(elementId("double rainbow!")).toBe("double-rainbow");
    expect(elementId("Mud")).toBe("mud");
  });

  it("keeps a repeated ingredient as two slots", () => {
    expect(catalogue.recipes).toContainEqual({
      id: "air+air>pressure",
      inputs: ["air", "air"],
      output: "pressure",
    });
  });

  it("keeps separate recipes for one result, merging a name's second raw id", () => {
    expect(
      catalogue.recipes.filter(({ output }) => output === "steam").map(({ id }) => id),
    ).toEqual(["fire+water>steam", "lava+water>steam"]);
    expect(catalogue.elements.filter(({ id }) => id === "steam")).toHaveLength(1);
    expect(findings.mergedElements).toEqual([{ id: "steam", rawIds: [5, 10] }]);
  });

  it("orders ingredient pairs canonically and drops exact duplicates, reporting them", () => {
    expect(recipeIds.filter((id) => id === "fire+water>steam")).toHaveLength(1);
    expect(findings.duplicateRecipes).toEqual([
      { inputs: ["fire", "water"], output: "steam", count: 2 },
    ]);
  });

  it("splits a pair with several results into one recipe per output, reporting it", () => {
    expect(recipeIds).toEqual(expect.arrayContaining(["earth+water>mud", "earth+water>plant"]));
    expect(findings.multiOutputPairs).toEqual([
      { inputs: ["earth", "water"], outputs: ["mud", "plant"] },
    ]);
  });

  it("drops and reports unresolved references and malformed recipes", () => {
    expect(findings.unresolvedReferences).toEqual([99]);
    expect(findings.malformedRecipes).toBe(1);
    expect(catalogue.recipes).toHaveLength(6);
  });

  it("records the starters as catalogue data and checks they exist", () => {
    expect(catalogue.starters).toEqual(starters);
    expect(findings.missingStarters).toEqual([]);
    expect(normalizeCatalogue(fixture, ["aether"]).findings.missingStarters).toEqual(["aether"]);
  });

  it("is deterministic", () => {
    expect(normalizeCatalogue(fixture, starters)).toEqual({ catalogue, findings });
  });

  it("reads the wiki's elements, tiers and paired recipes", () => {
    const wiki = parseWikiElements(wikitext);
    expect(wiki.elements).toEqual([
      { id: "air", name: "air", tier: 0, note: null },
      { id: "water", name: "water", tier: 0, note: null },
      { id: "steam", name: "Steam", tier: 1, note: null },
      { id: "wild-animal", name: "Wild animal", tier: 1, note: "FE" },
    ]);
    expect(wiki.recipes).toEqual([
      { inputs: ["fire", "ice"], output: "water" },
      { inputs: ["fire", "water"], output: "steam" },
      { inputs: ["air", "fire"], output: "steam" },
      { inputs: ["earth", "life"], output: "wild-animal" },
    ]);
  });

  it("lists the differences between the catalogue and the wiki", () => {
    const comparison = compareWithWiki(catalogue, parseWikiElements(wikitext));
    expect(comparison.elementsOnlyInWiki).toEqual(["wild-animal"]);
    expect(comparison.elementsOnlyInCatalogue).toEqual([
      "earth",
      "fire",
      "lava",
      "mud",
      "plant",
      "pressure",
    ]);
    expect(comparison.recipesOnlyInWiki).toEqual([
      "air+fire>steam",
      "earth+life>wild-animal",
      "fire+ice>water",
    ]);
    expect(comparison.recipesOnlyInCatalogue).not.toContain("fire+water>steam");
    expect(comparison.startersInWiki).toEqual(["air", "water"]);
  });

  it("formats a deterministic report naming every finding", () => {
    const wiki = parseWikiElements(wikitext);
    const report = formatReport(
      [{ label: "Fixture", url: "https://example.test/raw.json", revision: "r1", sha256: "00" }],
      catalogue,
      findings,
      wiki,
      compareWithWiki(catalogue, wiki),
    );
    expect(report).toContain("`steam`: raw ids 5, 10");
    expect(report).toContain("`fire + water → steam` ×2");
    expect(report).toContain("`earth + water` → `mud`, `plant`");
    expect(report).toContain("- raw id 99");
    expect(report).toContain("### Elements only in the wiki (1)");
    expect(report).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
  });
});
