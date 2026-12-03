// Validation and normalization of the raw Alchemy recipe catalogue (#1498). See
// doc/research/alchemy/README.md and doc/alchemy-explorer.md ("Catalogue boundary", "Element and
// recipe records"). Everything here is pure: it reads parsed data and returns records and findings.

/** The raw catalogue's shape: item names by numeric id, and recipes over those ids. */
export type RawCatalogue = {
  names: Record<string, string>;
  recipes: readonly { ingredients: readonly number[]; results: readonly number[] }[];
};

export type ElementId = string;
export type RecipeId = string;
export type ElementRecord = { id: ElementId; name: string };
export type RecipeRecord = {
  id: RecipeId;
  inputs: readonly [ElementId, ElementId];
  output: ElementId;
};
/** The normalized catalogue, in the record shape of doc/alchemy-explorer.md. */
export type Catalogue = {
  elements: readonly ElementRecord[];
  recipes: readonly RecipeRecord[];
  starters: readonly ElementId[];
};

/** What normalization found and how each case was handled. */
export type Findings = {
  /** Raw ids that share one element id (the same name twice); they become one element. */
  mergedElements: { id: ElementId; rawIds: number[] }[];
  /** Recipes that repeat an earlier one exactly once ids are normalized; dropped. */
  duplicateRecipes: { inputs: [ElementId, ElementId]; output: ElementId; count: number }[];
  /** Input pairs with more than one output: kept as separate recipes, one per output. */
  multiOutputPairs: { inputs: [ElementId, ElementId]; outputs: ElementId[] }[];
  /** Recipe ids that are not in `names`; the recipes using them are dropped. */
  unresolvedReferences: number[];
  /** Raw recipes without exactly two ingredients and at least one result; dropped. */
  malformedRecipes: number;
  /** Configured starters missing from the catalogue. */
  missingStarters: ElementId[];
  /** Recipes whose output is one of its own inputs (kept: they are ordinary records). */
  selfProducing: RecipeId[];
};

/**
 * A stable element id from its name: lower case, words joined by hyphens, other punctuation
 * dropped ("Wild animal" → "wild-animal", "jack-o'-lantern" → "jack-o-lantern").
 */
export function elementId(name: string): ElementId {
  return name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const recipeId = (inputs: readonly [ElementId, ElementId], output: ElementId): RecipeId =>
  `${inputs[0]}+${inputs[1]}>${output}`;

const pair = (a: ElementId, b: ElementId): [ElementId, ElementId] => (a <= b ? [a, b] : [b, a]);
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Normalizes a raw catalogue: element ids from names, unordered ingredient pairs in canonical
 * order (repeated ingredients kept as two slots), one recipe per output, exact duplicates removed.
 * Nothing is silently repaired: every dropped or merged item is listed in the findings.
 */
export function normalizeCatalogue(
  raw: RawCatalogue,
  starters: readonly ElementId[],
): { catalogue: Catalogue; findings: Findings } {
  const idOf = new Map<number, ElementId>();
  const names = new Map<ElementId, string>();
  const rawIdsOf = new Map<ElementId, number[]>();
  for (const [rawId, name] of Object.entries(raw.names)) {
    const id = elementId(name);
    idOf.set(Number(rawId), id);
    if (!names.has(id)) names.set(id, name);
    rawIdsOf.set(id, [...(rawIdsOf.get(id) ?? []), Number(rawId)]);
  }
  const unresolved = new Set<number>();
  let malformedRecipes = 0;
  const recipes = new Map<RecipeId, RecipeRecord>();
  const counts = new Map<RecipeId, number>();
  for (const { ingredients, results } of raw.recipes) {
    if (ingredients.length !== 2 || results.length === 0) {
      malformedRecipes++;
      continue;
    }
    const missing = [...ingredients, ...results].filter((rawId) => !idOf.has(rawId));
    if (missing.length > 0) {
      for (const rawId of missing) unresolved.add(rawId);
      continue;
    }
    const inputs = pair(idOf.get(ingredients[0])!, idOf.get(ingredients[1])!);
    for (const result of results) {
      const output = idOf.get(result)!;
      const id = recipeId(inputs, output);
      counts.set(id, (counts.get(id) ?? 0) + 1);
      if (!recipes.has(id)) recipes.set(id, { id, inputs, output });
    }
  }
  const sortedRecipes = [...recipes.values()].sort((a, b) => byText(a.id, b.id));
  const outputsByPair = new Map<string, ElementId[]>();
  for (const recipe of sortedRecipes) {
    const key = recipe.inputs.join("+");
    outputsByPair.set(key, [...(outputsByPair.get(key) ?? []), recipe.output]);
  }
  const catalogue: Catalogue = {
    elements: [...names].map(([id, name]) => ({ id, name })).sort((a, b) => byText(a.id, b.id)),
    recipes: sortedRecipes,
    starters: [...starters],
  };
  const findings: Findings = {
    mergedElements: [...rawIdsOf]
      .filter(([, rawIds]) => rawIds.length > 1)
      .map(([id, rawIds]) => ({ id, rawIds })),
    duplicateRecipes: sortedRecipes
      .filter(({ id }) => counts.get(id)! > 1)
      .map(({ id, inputs, output }) => ({
        inputs: [...inputs],
        output,
        count: counts.get(id)!,
      })),
    multiOutputPairs: [...outputsByPair]
      .filter(([, outputs]) => outputs.length > 1)
      .map(([key, outputs]) => ({ inputs: key.split("+") as [ElementId, ElementId], outputs })),
    unresolvedReferences: [...unresolved].sort((a, b) => a - b),
    malformedRecipes,
    missingStarters: starters.filter((id) => !names.has(id)),
    selfProducing: sortedRecipes
      .filter(({ inputs, output }) => inputs.includes(output))
      .map(({ id }) => id),
  };
  return { catalogue, findings };
}

/** One element row of the wiki's element list. */
export type WikiElement = { id: ElementId; name: string; tier: number; note: string | null };
export type WikiCatalogue = {
  elements: WikiElement[];
  recipes: { inputs: [ElementId, ElementId]; output: ElementId }[];
};

/**
 * Reads the wiki's "Elements (Little Alchemy 1)" wikitext. Starting elements are tier 0; each
 * "Tier N elements" section gives its rows tier N. A row is `|{{Icon|Name}} (FE) ||
 * {{RecipesT|a|b|c|d}}`, its recipe ingredients in consecutive pairs; a starter row may list a
 * recipe as `* {{Icon|a}} + {{Icon|b}}` lines.
 */
export function parseWikiElements(wikitext: string): WikiCatalogue {
  const elements: WikiElement[] = [];
  const recipes: WikiCatalogue["recipes"] = [];
  let tier = -1;
  let current: ElementId | null = null;
  for (const line of wikitext.split("\n")) {
    const section = /^===\s*(Starting elements|Tier (\d+) elements)\s*===/.exec(line);
    if (section) {
      tier = section[2] === undefined ? 0 : Number(section[2]);
      current = null;
      continue;
    }
    if (tier < 0) continue;
    const row =
      /^\|\{\{Icon\|([^}]+)\}\}\s*(?:\((\w+)\))?\s*(?:\|\|\s*\{\{RecipesT\|([^}]*)\}\})?/.exec(
        line,
      );
    if (row) {
      const name = row[1].trim();
      current = elementId(name);
      elements.push({ id: current, name, tier, note: row[2] ?? null });
      const ingredients = (row[3] ?? "").split("|").map((part) => elementId(part.trim()));
      for (let i = 0; i + 1 < ingredients.length; i += 2)
        recipes.push({ inputs: pair(ingredients[i], ingredients[i + 1]), output: current });
      continue;
    }
    const listed = /^\*\s*\{\{Icon\|([^}]+)\}\}\s*\+\s*\{\{Icon\|([^}]+)\}\}/.exec(line);
    if (listed && current)
      recipes.push({
        inputs: pair(elementId(listed[1].trim()), elementId(listed[2].trim())),
        output: current,
      });
  }
  return { elements, recipes };
}

export type WikiComparison = {
  elementsOnlyInCatalogue: ElementId[];
  elementsOnlyInWiki: ElementId[];
  recipesOnlyInCatalogue: RecipeId[];
  recipesOnlyInWiki: RecipeId[];
  startersInWiki: ElementId[];
};

/** Differences between the normalized catalogue and the wiki, by element id and recipe id. */
export function compareWithWiki(catalogue: Catalogue, wiki: WikiCatalogue): WikiComparison {
  const catalogueElements = new Set(catalogue.elements.map(({ id }) => id));
  const wikiElements = new Set(wiki.elements.map(({ id }) => id));
  const catalogueRecipes = new Set(catalogue.recipes.map(({ id }) => id));
  const wikiRecipes = new Set(wiki.recipes.map(({ inputs, output }) => recipeId(inputs, output)));
  const missingFrom = (from: Set<string>, other: Set<string>) =>
    [...from].filter((item) => !other.has(item)).sort(byText);
  return {
    elementsOnlyInCatalogue: missingFrom(catalogueElements, wikiElements),
    elementsOnlyInWiki: missingFrom(wikiElements, catalogueElements),
    recipesOnlyInCatalogue: missingFrom(catalogueRecipes, wikiRecipes),
    recipesOnlyInWiki: missingFrom(wikiRecipes, catalogueRecipes),
    startersInWiki: wiki.elements.filter(({ tier }) => tier === 0).map(({ id }) => id),
  };
}

/** A raw source as the report cites it. */
export type ReportSource = { label: string; url: string; revision: string; sha256: string };

const list = (items: readonly string[]) =>
  items.length === 0 ? "None.\n" : `${items.map((item) => `- \`${item}\``).join("\n")}\n`;

/**
 * The normalization report: provenance, counts, every finding and every wiki discrepancy. It is
 * deterministic (no timestamps), so running the normalizer twice gives the same file.
 */
export function formatReport(
  sources: readonly ReportSource[],
  catalogue: Catalogue,
  findings: Findings,
  wiki: WikiCatalogue,
  comparison: WikiComparison,
): string {
  const lines = [
    "# Alchemy catalogue normalization report (#1498)",
    "",
    "Generated by `npm run alchemy:normalize` from the raw sources below; do not edit by hand. The procedure and the decisions taken on these findings are in [README.md](README.md).",
    "",
    "## Sources",
    "",
    ...sources.map(
      ({ label, url, revision, sha256 }) =>
        `- [${label}](${url}): revision \`${revision}\`, SHA-256 \`${sha256}\``,
    ),
    "",
    "## Counts",
    "",
    `- Normalized catalogue: ${catalogue.elements.length} elements, ${catalogue.recipes.length} recipes, starters ${catalogue.starters.map((id) => `\`${id}\``).join(", ")}.`,
    `- Wiki element list: ${wiki.elements.length} elements, ${wiki.recipes.length} recipes, tier-0 starters ${comparison.startersInWiki.map((id) => `\`${id}\``).join(", ")}.`,
    `- Malformed raw recipes (not two ingredients and at least one result), dropped: ${findings.malformedRecipes}.`,
    `- Missing configured starters: ${findings.missingStarters.length === 0 ? "none" : findings.missingStarters.join(", ")}.`,
    "",
    "## Findings in the raw catalogue",
    "",
    "### Unresolved references (recipes dropped)",
    "",
    findings.unresolvedReferences.length === 0
      ? "None.\n"
      : `${findings.unresolvedReferences.map((id) => `- raw id ${id}`).join("\n")}\n`,
    "### Elements merged (one name under several raw ids)",
    "",
    findings.mergedElements.length === 0
      ? "None.\n"
      : `${findings.mergedElements.map(({ id, rawIds }) => `- \`${id}\`: raw ids ${rawIds.join(", ")}`).join("\n")}\n`,
    "### Duplicate recipes (kept once)",
    "",
    findings.duplicateRecipes.length === 0
      ? "None.\n"
      : `${findings.duplicateRecipes.map(({ inputs, output, count }) => `- \`${inputs[0]} + ${inputs[1]} → ${output}\` ×${count}`).join("\n")}\n`,
    "### Input pairs with several outputs (kept as one recipe per output)",
    "",
    findings.multiOutputPairs.length === 0
      ? "None.\n"
      : `${findings.multiOutputPairs.map(({ inputs, outputs }) => `- \`${inputs[0]} + ${inputs[1]}\` → ${outputs.map((id) => `\`${id}\``).join(", ")}`).join("\n")}\n`,
    "### Recipes that produce one of their own inputs (kept)",
    "",
    list(findings.selfProducing),
    "## Wiki discrepancies",
    "",
    "Compared by element id and by recipe (unordered input pair and output). The raw catalogue is not changed to match the wiki; these lists are for the shipping decision.",
    "",
    `### Elements only in the raw catalogue (${comparison.elementsOnlyInCatalogue.length})`,
    "",
    list(comparison.elementsOnlyInCatalogue),
    `### Elements only in the wiki (${comparison.elementsOnlyInWiki.length})`,
    "",
    list(comparison.elementsOnlyInWiki),
    `### Recipes only in the raw catalogue (${comparison.recipesOnlyInCatalogue.length})`,
    "",
    list(comparison.recipesOnlyInCatalogue),
    `### Recipes only in the wiki (${comparison.recipesOnlyInWiki.length})`,
    "",
    list(comparison.recipesOnlyInWiki),
  ];
  return `${lines.join("\n").trimEnd()}\n`;
}
