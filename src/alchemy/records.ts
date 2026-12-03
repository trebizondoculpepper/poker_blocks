/**
 * Alchemy element and recipe records (#1500; doc/alchemy-explorer.md, "Element and recipe
 * records"). Ids are opaque handles: code looks records up and links graph vertices by them and
 * never chooses behaviour by one. Pure data, no DOM and no dev dependency.
 */
export type ElementId = string;
export type RecipeId = string;

export type ElementRecord = { readonly id: ElementId; readonly name: string };
/** Exactly two unordered input slots, stored in canonical (sorted) order, and one output. */
export type RecipeRecord = {
  readonly id: RecipeId;
  readonly inputs: readonly [ElementId, ElementId];
  readonly output: ElementId;
};
export type Catalogue = {
  readonly elements: readonly ElementRecord[];
  readonly recipes: readonly RecipeRecord[];
  /** The generation-zero elements, as catalogue data rather than a flag on an element. */
  readonly starters: readonly ElementId[];
};

export type CatalogueValidation =
  | { readonly valid: true; readonly catalogue: Catalogue }
  | { readonly valid: false; readonly problems: readonly string[] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;

/** Every value that occurs more than once, in first-repeat order. */
function repeats(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) (seen.has(value) ? repeated : seen).add(value);
  return [...repeated];
}

/**
 * Checks loaded data against the record shape and refuses it as a whole when anything is wrong:
 * a malformed record, a duplicate element or recipe id, a recipe without exactly two inputs in
 * canonical order and one output, the same recipe twice, or a reference to an unknown element.
 * Nothing is repaired here; normalization (#1498) is where problems are resolved.
 */
export function validateCatalogue(data: unknown): CatalogueValidation {
  const problems: string[] = [];
  const refuse = (problem: string) => problems.push(problem);
  if (!isRecord(data)) return { valid: false, problems: ["catalogue is not an object"] };
  const { elements, recipes, starters } = data;
  if (!Array.isArray(elements) || !Array.isArray(recipes) || !Array.isArray(starters))
    return { valid: false, problems: ["catalogue needs elements, recipes and starters arrays"] };

  const elementRecords = elements.filter(
    (element): element is ElementRecord =>
      isRecord(element) && isText(element.id) && isText(element.name),
  );
  if (elementRecords.length < elements.length)
    refuse(`${elements.length - elementRecords.length} malformed element record(s)`);
  const known = new Set(elementRecords.map(({ id }) => id));
  for (const id of repeats(elementRecords.map(({ id }) => id))) refuse(`duplicate element ${id}`);

  const recipeRecords: RecipeRecord[] = [];
  for (const recipe of recipes) {
    const inputs = isRecord(recipe) ? recipe.inputs : undefined;
    if (
      !isRecord(recipe) ||
      !isText(recipe.id) ||
      !isText(recipe.output) ||
      !Array.isArray(inputs) ||
      inputs.length !== 2 ||
      !inputs.every(isText)
    ) {
      refuse(`malformed recipe ${JSON.stringify(recipe)}: needs an id, two inputs and an output`);
      continue;
    }
    const [first, second] = inputs as [string, string];
    if (first > second) refuse(`recipe ${recipe.id}: inputs are not in canonical order`);
    for (const id of [first, second, recipe.output].filter((ref) => !known.has(ref)))
      refuse(`recipe ${recipe.id}: unknown element ${id}`);
    recipeRecords.push({ id: recipe.id, inputs: [first, second], output: recipe.output });
  }
  for (const id of repeats(recipeRecords.map(({ id }) => id))) refuse(`duplicate recipe id ${id}`);
  for (const route of repeats(
    recipeRecords.map(({ inputs, output }) => `${inputs[0]} + ${inputs[1]} → ${output}`),
  ))
    refuse(`the same recipe twice: ${route}`);

  for (const starter of starters)
    if (!isText(starter) || !known.has(starter)) refuse(`unknown starter ${String(starter)}`);

  return problems.length > 0
    ? { valid: false, problems }
    : {
        valid: true,
        catalogue: {
          elements: elementRecords.map(({ id, name }) => ({ id, name })),
          recipes: recipeRecords,
          starters: starters as ElementId[],
        },
      };
}
