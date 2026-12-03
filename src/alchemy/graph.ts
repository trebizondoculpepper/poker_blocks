/**
 * The pure recipe graph projection (#1500; doc/alchemy-explorer.md, "Graph projection"): an
 * immutable directed bipartite graph with one element vertex per element and one unnamed recipe
 * junction per recipe. It holds no DOM, layout or rendering state, and its order follows the
 * catalogue's, so layouts and tests are stable.
 */
import type { Catalogue, ElementId, RecipeId } from "./records";

export type ElementVertex = { readonly id: ElementId; readonly name: string };
export type RecipeJunction = { readonly id: RecipeId };
/** One edge per distinct input: a repeated ingredient is one edge of multiplicity 2 (drawn ×2). */
export type InputEdge = {
  readonly from: ElementId;
  readonly to: RecipeId;
  readonly multiplicity: number;
};
export type OutputEdge = { readonly from: RecipeId; readonly to: ElementId };

export type RecipeGraph = {
  readonly elements: readonly ElementVertex[];
  readonly recipes: readonly RecipeJunction[];
  readonly inputEdges: readonly InputEdge[];
  readonly outputEdges: readonly OutputEdge[];
};

/** Projects a validated catalogue (see `validateCatalogue`) onto its recipe graph. */
export function buildRecipeGraph(catalogue: Catalogue): RecipeGraph {
  const inputEdges: InputEdge[] = [];
  for (const recipe of catalogue.recipes) {
    const slots = new Map<ElementId, number>();
    for (const input of recipe.inputs) slots.set(input, (slots.get(input) ?? 0) + 1);
    for (const [from, multiplicity] of slots)
      inputEdges.push({ from, to: recipe.id, multiplicity });
  }
  return Object.freeze({
    elements: Object.freeze(catalogue.elements.map(({ id, name }) => Object.freeze({ id, name }))),
    recipes: Object.freeze(catalogue.recipes.map(({ id }) => Object.freeze({ id }))),
    inputEdges: Object.freeze(inputEdges.map((edge) => Object.freeze(edge))),
    outputEdges: Object.freeze(
      catalogue.recipes.map(({ id, output }) => Object.freeze({ from: id, to: output })),
    ),
  });
}
