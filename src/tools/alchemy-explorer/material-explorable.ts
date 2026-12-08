/**
 * The material provider for the Explorer's shared detail page (#1525; doc/alchemy-explorer.md,
 * "Explorable objects and detail pages"). A material's page shows its ID, generation, derived
 * base score, primary recipe and ingredient trail, and links the recipes that make it ("Made by")
 * and the recipes it is an ingredient of ("Used in"). The materials it combines with are those
 * recipes' other ingredients, one step further on the same page. It reads the same derived model
 * as the inspector and stores nothing.
 */
import type { ElementId } from "../../alchemy/records";
import { noArtworkPrompts } from "./artwork-prompts";
import { explorableProviders, type ExplorableLink } from "./explorable";
import {
  describeArtwork,
  describeMaterial,
  ingredientsText,
  type InspectorModel,
} from "./inspector";

/** The provider name materials are addressed by. */
export const materialProvider = "material";
const recipeProvider = "recipe";

/**
 * The ingredient trail: each primary recipe from this material down to the starters, depth first
 * and each material once, as "Product = ingredients" steps. A starter's trail is "starter".
 */
export function ingredientTrail(model: InspectorModel, id: ElementId): string {
  const entry = model.metadata.get(id);
  if (!entry?.reachable) return "unreachable";
  const steps: string[] = [];
  const seen = new Set<ElementId>();
  const visit = (element: ElementId) => {
    const found = model.metadata.get(element);
    if (seen.has(element) || !found?.reachable || !found.primaryRecipe) return;
    seen.add(element);
    const recipe = found.primaryRecipe;
    steps.push(`${model.names.get(element) ?? element} = ${ingredientsText(model, recipe)}`);
    for (const input of model.recipes.get(recipe)?.inputs ?? []) visit(input.id);
  };
  visit(id);
  return steps.length ? steps.join("; ") : "starter";
}

explorableProviders.register(
  materialProvider,
  ({ derived, prompts = noArtworkPrompts }) =>
    (id) => {
      if (!derived.names.has(id)) return undefined;
      const link =
        (label: string) =>
        (recipe: string): ExplorableLink => ({
          label,
          target: { provider: recipeProvider, id: recipe },
          multiplicity: 1,
        });
      const recipes = [...derived.recipes];
      const { title, rows } = describeMaterial(derived, id);
      // The material's icon, from its artwork through the shared `materialIcon` query (#1536).
      const { icon } = describeArtwork(derived, id);
      return {
        title,
        ...(icon ? { icon } : {}),
        fields: [
          ...rows,
          ["Ingredient trail", ingredientTrail(derived, id)],
          // Each artwork set's configured appearance prompt for it, if any (#1542).
          ...prompts(id).map(({ set, prompt }) => [`Configured prompt (${set})`, prompt] as const),
        ],
        links: [
          ...recipes
            .filter(([, { output }]) => output === id)
            .map(([recipe]) => link("Made by")(recipe)),
          ...recipes
            .filter(([, { inputs }]) => inputs.some((input) => input.id === id))
            .map(([recipe]) => link("Used in")(recipe)),
        ],
      };
    },
);
