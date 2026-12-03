/**
 * Catalogue sources (#1500; doc/alchemy-explorer.md, "Catalogue boundary" item 3). Code reads a
 * catalogue only through a loader registered here by source name, and every loader's data is
 * validated as a whole before use, so moving from the fixture to the real catalogue is a
 * configuration change. Nothing checks which source it got.
 */
import { Registry } from "../core/registry";
import { alchemyFixture } from "./fixture";
import { validateCatalogue, type Catalogue } from "./records";

/** Supplies a catalogue's unvalidated data. */
export type CatalogueLoader = () => Promise<unknown>;

export const catalogueSources = new Registry<CatalogueLoader>("alchemy catalogue source");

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
  const result = validateCatalogue(await catalogueSources.get(source)());
  if (!result.valid) throw new CatalogueRefused(source, result.problems);
  return result.catalogue;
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

catalogueSources.register("fixture", async () => alchemyFixture);
catalogueSources.register(
  "normalized",
  localFileLoader(
    import.meta.glob("/doc/research/alchemy/normalized/little-alchemy-1.json", {
      import: "default",
    }),
    "run `npm run alchemy:acquire && npm run alchemy:normalize`",
  ),
);
