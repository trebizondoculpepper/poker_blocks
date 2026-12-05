/**
 * The recipe provider for the Explorer's shared detail page (#1526; doc/alchemy-explorer.md,
 * "Explorable objects and detail pages"). A recipe's page shows its ID, both ingredient slots (a
 * repeated ingredient as one ×2 slot), its single product, its generation and a one-line
 * explanation derived from display names, and links each ingredient ("Ingredient") and the
 * product ("Product") to their material pages. Everything is read from the shared catalogue's
 * derived model; nothing is stored.
 */
import { explorableProviders } from "./explorable";
import { describeRecipe, ingredientsText, type InspectorModel } from "./inspector";
import { materialProvider } from "./material-explorable";

/** The provider name recipes are addressed by. */
export const recipeProvider = "recipe";

/** "Fire and Water combine into Steam"; "Air ×2 combines into Pressure" for a repeat. */
export function recipeExplanation(model: InspectorModel, id: string): string {
  const parts = model.recipes.get(id)!;
  const name = (element: string) => model.names.get(element) ?? element;
  const subject = parts.inputs.length > 1;
  const ingredients = subject
    ? parts.inputs.map(({ id: input }) => name(input)).join(" and ")
    : ingredientsText(model, id);
  return `${ingredients} ${subject ? "combine" : "combines"} into ${name(parts.output)}`;
}

explorableProviders.register(recipeProvider, ({ derived }) => (id) => {
  const parts = derived.recipes.get(id);
  if (!parts) return undefined;
  const name = (element: string) => derived.names.get(element) ?? element;
  return {
    title: `${ingredientsText(derived, id)} → ${name(parts.output)}`,
    fields: [...describeRecipe(derived, id).rows, ["Explanation", recipeExplanation(derived, id)]],
    links: [
      ...parts.inputs.map(({ id: input, multiplicity }) => ({
        label: "Ingredient",
        target: { provider: materialProvider, id: input },
        multiplicity,
      })),
      {
        label: "Product",
        target: { provider: materialProvider, id: parts.output },
        multiplicity: 1,
      },
    ],
  };
});
