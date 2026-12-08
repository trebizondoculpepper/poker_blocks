/**
 * Catalogue sources (#1500; doc/alchemy-explorer.md, "Catalogue boundary" item 3). Code reads a
 * catalogue only through a loader registered here by source name, and every loader's data is
 * validated as a whole before use, so moving from the fixture to the real catalogue is a
 * configuration change. Nothing checks which source it got.
 */
import { Registry } from "../core/registry";
import { alchemyFixture } from "./fixture";
import {
  composeMaterialDefinitions,
  type AlchemyMaterialDefinition,
  type MaterialConfiguration,
} from "./material-definitions";
import { validateCatalogue, type Catalogue } from "./records";

/** Supplies a catalogue's unvalidated data. */
export type CatalogueLoader = () => Promise<unknown>;

/**
 * A catalogue source: its loader and the committed material configuration scoped to it (#1541;
 * doc/alchemy-explorer.md, "Shared icon resolution and catalogue-scoped artwork"). Without
 * `materials` its definitions have identity only.
 */
export type CatalogueSource = {
  readonly load: CatalogueLoader;
  readonly materials?: MaterialConfiguration;
};

export const catalogueSources = new Registry<CatalogueSource>("alchemy catalogue source");

/** Thrown when a source's data fails validation; `problems` lists every reason. */
export class CatalogueRefused extends Error {
  readonly problems: readonly string[];
  constructor(source: string, problems: readonly string[]) {
    super(`Alchemy catalogue "${source}" refused: ${problems.join("; ")}`);
    this.problems = problems;
  }
}

/** Loads the named source and validates it, refusing it as a whole on any problem. */
export async function loadCatalogue(source: string): Promise<Catalogue> {
  const result = validateCatalogue(await catalogueSources.get(source).load());
  if (!result.valid) throw new CatalogueRefused(source, result.problems);
  return result.catalogue;
}

/**
 * Loads the named source and composes its material definitions from its own configuration,
 * validated against that catalogue alone: any problem refuses the source as a whole.
 */
export async function loadMaterialDefinitions(
  source: string,
): Promise<{ catalogue: Catalogue; definitions: readonly AlchemyMaterialDefinition[] }> {
  const catalogue = await loadCatalogue(source);
  const composed = composeMaterialDefinitions(
    catalogue,
    catalogueSources.get(source).materials ?? [],
  );
  if (!composed.valid) throw new CatalogueRefused(source, composed.problems);
  return { catalogue, definitions: composed.definitions };
}

/**
 * A loader for a local JSON file that may be absent, from a Vite glob of exactly that file. The
 * normalized catalogue is Git-ignored (#1498), so a checkout without it gets a clear refusal
 * naming the commands that produce it, rather than a build error.
 */
export function localFileLoader(
  modules: Record<string, () => Promise<unknown>>,
  remedy: string,
): CatalogueLoader {
  return async () => {
    const [load] = Object.values(modules);
    if (!load) throw new Error(`Alchemy catalogue not available locally: ${remedy}`);
    return load();
  };
}

catalogueSources.register("fixture", {
  load: async () => alchemyFixture,
  // A test asset on one fixture material, so artwork and its absence are both exercised.
  materials: [{ id: "water", artwork: { provider: "image", config: { asset: "fixture-swatch" } } }],
});
catalogueSources.register("normalized", {
  load: localFileLoader(
    import.meta.glob("/doc/research/alchemy/normalized/little-alchemy-1.json", {
      import: "default",
    }),
    "run `npm run alchemy:acquire && npm run alchemy:normalize`",
  ),
  // The approved first artwork set (#1522, #1554): each entry names its own committed asset, keyed
  // by file name. Checked only when this catalogue loads; materials without an entry keep labels.
  materials: [
    { id: "earth", artwork: { provider: "image", config: { asset: "earth" } } },
    { id: "air", artwork: { provider: "image", config: { asset: "air" } } },
    { id: "fire", artwork: { provider: "image", config: { asset: "fire" } } },
    { id: "water", artwork: { provider: "image", config: { asset: "water" } } },
    { id: "dust", artwork: { provider: "image", config: { asset: "dust" } } },
    { id: "energy", artwork: { provider: "image", config: { asset: "energy" } } },
    { id: "lava", artwork: { provider: "image", config: { asset: "lava" } } },
    { id: "mud", artwork: { provider: "image", config: { asset: "mud" } } },
  ],
});
