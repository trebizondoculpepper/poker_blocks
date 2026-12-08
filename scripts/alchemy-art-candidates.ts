// Lists the local normalized catalogue's materials at one minimum generation, each with its
// primary recipe (#1519), as JSON: the input for writing artwork prompts (#1523).
//   npm run alchemy:art:candidates -- 3
// The catalogue is Git-ignored third-party data (#1498): run this locally and commit only the
// prompts written from it, keyed by material id.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { normalizedCatalogueDir } from "./alchemy-catalogue.ts";
import { validateCatalogue } from "../src/alchemy/records.ts";
import { buildRecipeGraph } from "../src/alchemy/graph.ts";
import { generationDepths } from "../src/alchemy/generation.ts";
import { materialMetadata, recipeParts } from "../src/alchemy/metadata.ts";

const generation = Number(process.argv[2]);
if (!Number.isInteger(generation) || generation < 0) {
  console.error("Give the generation to list, e.g. `npm run alchemy:art:candidates -- 3`.");
  process.exit(1);
}
const root = join(import.meta.dirname, "..");
const checked = validateCatalogue(
  JSON.parse(readFileSync(join(root, normalizedCatalogueDir, "little-alchemy-1.json"), "utf8")),
);
if (!checked.valid)
  throw new Error(`Alchemy catalogue "normalized" refused: ${checked.problems.join("; ")}`);
const { catalogue } = checked;
const graph = buildRecipeGraph(catalogue);
const metadata = materialMetadata(
  graph,
  catalogue.starters,
  generationDepths(graph, catalogue.starters),
);
const parts = recipeParts(graph);
const names = new Map(catalogue.elements.map(({ id, name }) => [id, name]));
const listed = catalogue.elements.flatMap(({ id, name }) => {
  const found = metadata.get(id);
  if (!found?.reachable || found.generation !== generation) return [];
  const recipe = found.primaryRecipe === undefined ? undefined : parts.get(found.primaryRecipe);
  const ingredients = recipe?.inputs.flatMap(({ id: input, multiplicity }) =>
    Array.from({ length: multiplicity }, () => names.get(input) ?? input),
  );
  return [{ id, name, primaryRecipe: found.primaryRecipe, ingredients }];
});
console.log(JSON.stringify(listed, null, 2));
console.error(`${listed.length} material(s) at generation ${generation}.`);
