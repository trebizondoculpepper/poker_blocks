// Download the raw Alchemy recipe catalogue into its Git-ignored folder (#1497).
//   npm run alchemy:acquire
import { join } from "node:path";
import { acquireCatalogue, rawCatalogueDir, rawSources } from "./alchemy-catalogue.ts";

const fetchBytes = async (url: string): Promise<Uint8Array> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`GET ${url}: ${response.status} ${response.statusText}`);
  return new Uint8Array(await response.arrayBuffer());
};

for (const source of rawSources) {
  const result = await acquireCatalogue(
    source,
    join(import.meta.dirname, "..", rawCatalogueDir),
    fetchBytes,
  );
  console.log(`${result.status}: ${result.file}`);
  console.log(`provenance: ${result.provenance}`);
}
