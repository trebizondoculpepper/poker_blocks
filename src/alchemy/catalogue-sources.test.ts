import { describe, expect, it } from "vite-plus/test";
import {
  catalogueSources,
  CatalogueRefused,
  loadCatalogue,
  loadMaterialDefinitions,
  localFileLoader,
} from "./catalogue-sources";
import { alchemyFixture } from "./fixture";
import { buildRecipeGraph } from "./graph";
import { generationDepths } from "./generation";
import { alchemyAsset } from "./assets";
import { materialArtworkProviders } from "../visual/material-artwork";

/** Whether this checkout has produced the Git-ignored normalized catalogue (#1498). */
const normalizedAvailable =
  Object.keys(import.meta.glob("/doc/research/alchemy/normalized/little-alchemy-1.json")).length >
  0;

describe("Alchemy catalogue sources (#1500)", () => {
  it("registers the fixture and the normalized catalogue by name", () => {
    expect(catalogueSources.names()).toEqual(["fixture", "normalized"]);
  });

  it("loads and validates the fixture", async () => {
    expect(await loadCatalogue("fixture")).toEqual(alchemyFixture);
  });

  it("refuses an unknown source", async () => {
    await expect(loadCatalogue("nowhere")).rejects.toThrow(/Unknown alchemy catalogue source/);
  });

  it("explains how to produce a missing local file", async () => {
    await expect(localFileLoader({}, "run the normalizer")()).rejects.toThrow(
      "Alchemy catalogue not available locally: run the normalizer",
    );
    expect(await localFileLoader({ "/x.json": async () => 42 }, "")()).toBe(42);
  });

  it("refuses invalid data as a whole", async () => {
    catalogueSources.register("test-invalid", {
      load: async () => ({ ...alchemyFixture, starters: ["aether"] }),
    });
    const refusal = await loadCatalogue("test-invalid").catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(CatalogueRefused);
    expect((refusal as CatalogueRefused).problems).toEqual(["unknown starter aether"]);
  });

  it("configures the normalized catalogue's artwork with committed assets (#1554, #1561)", () => {
    const materials = catalogueSources.get("normalized").materials ?? [];
    const ids = materials.map(({ id }) => id);
    expect(ids.slice(0, 8)).toEqual([
      "earth",
      "air",
      "fire",
      "water",
      "dust",
      "energy",
      "lava",
      "mud",
    ]);
    expect(new Set(ids).size).toBe(200);
    expect(ids).toHaveLength(200);
    const missing = materials.flatMap(({ artwork }) =>
      artwork
        ? materialArtworkProviders
            .get(artwork.provider)
            .assets(artwork.config)
            .filter((key) => !alchemyAsset(key))
        : [],
    );
    expect(missing).toEqual([]);
  });

  // Runs only where `npm run alchemy:acquire && npm run alchemy:normalize` has been run: the
  // normalized catalogue is Git-ignored and never in CI.
  it.runIf(normalizedAvailable)(
    "loads the local normalized catalogue and projects it",
    async () => {
      const catalogue = await loadCatalogue("normalized");
      const graph = buildRecipeGraph(catalogue);
      expect(graph.elements.length).toBeGreaterThan(500);
      expect(graph.outputEdges).toHaveLength(catalogue.recipes.length);
      expect(catalogue.starters).toEqual(["air", "earth", "fire", "water"]);
    },
  );

  // #1561: every material through generation six has mapped artwork.
  it.runIf(normalizedAvailable)(
    "maps artwork for every normalized material through generation six",
    async () => {
      const { catalogue, definitions } = await loadMaterialDefinitions("normalized");
      const graph = buildRecipeGraph(catalogue);
      const depths = generationDepths(graph, catalogue.starters);
      const unmapped = definitions.filter(({ identity, artwork }) => {
        const depth = depths.elements.get(identity.id);
        return depth?.reachable === true && depth.generation <= 6 && !artwork;
      });
      expect(unmapped.map(({ identity }) => identity.id)).toEqual([]);
    },
  );
});
