// Normalize the raw Alchemy recipe catalogue and report what was found (#1498).
//   npm run alchemy:acquire && npm run alchemy:normalize
// Writes the normalized catalogue to the Git-ignored doc/research/alchemy/normalized/ and the
// committed report to doc/research/alchemy/normalization-report.md.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  littleAlchemyOne,
  littleAlchemyOneWiki,
  normalizedCatalogueDir,
  rawCatalogueDir,
  rawFileName,
  type CatalogueSource,
} from "./alchemy-catalogue.ts";
import {
  compareWithWiki,
  formatReport,
  normalizeCatalogue,
  parseWikiElements,
} from "./alchemy-normalize.ts";

const root = join(import.meta.dirname, "..");
const raw = (source: CatalogueSource) =>
  readFileSync(join(root, rawCatalogueDir, rawFileName(source)), "utf8");

const { catalogue, findings } = normalizeCatalogue(JSON.parse(raw(littleAlchemyOne)), [
  "air",
  "earth",
  "fire",
  "water",
]);
const wiki = parseWikiElements(
  (JSON.parse(raw(littleAlchemyOneWiki)) as { parse: { wikitext: string } }).parse.wikitext,
);
const comparison = compareWithWiki(catalogue, wiki);

const normalizedDir = join(root, normalizedCatalogueDir);
mkdirSync(normalizedDir, { recursive: true });
writeFileSync(
  join(normalizedDir, "little-alchemy-1.json"),
  `${JSON.stringify(catalogue, null, 2)}\n`,
);
writeFileSync(
  join(root, "doc/research/alchemy/normalization-report.md"),
  formatReport(
    [
      { label: "Raw catalogue", ...littleAlchemyOne },
      { label: "Wiki element list", ...littleAlchemyOneWiki },
    ],
    catalogue,
    findings,
    wiki,
    comparison,
  ),
);
console.log(
  `${catalogue.elements.length} elements, ${catalogue.recipes.length} recipes → ${normalizedCatalogueDir}/little-alchemy-1.json`,
);
