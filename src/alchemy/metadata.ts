/**
 * Derived material metadata (#1519; doc/alchemy-explorer.md, "Derived material metadata: base
 * score and primary recipe"). One pure lookup keyed by material (element) ID with its generation,
 * base score and primary recipe, computed over the whole graph:
 *
 * - each starter has base score 1 and no primary recipe;
 * - another reachable material's candidates are the recipes that produce it and attain its
 *   minimum generation; a recipe scores the sum of its two ingredients' base scores plus one,
 *   counting a repeated ingredient twice;
 * - the primary recipe is the lowest-scoring candidate, ties going to the lowest recipe ID;
 * - an unreachable material has none of these, reported explicitly.
 *
 * A candidate's ingredients always have a lower generation than its output, so evaluating in
 * ascending generation order never recurses through a cycle.
 */
import type { GenerationDepths } from "./generation";
import type { RecipeGraph } from "./graph";
import type { ElementId, RecipeId } from "./records";

export type MaterialMetadata =
  | {
      readonly reachable: true;
      readonly generation: number;
      readonly baseScore: number;
      /** Undefined for a starter. */
      readonly primaryRecipe: RecipeId | undefined;
    }
  | { readonly reachable: false };

/** The starters' base score (owner, #1518). */
export const starterBaseScore = 1;

/** A recipe's ingredients, each distinct input once with its multiplicity, and its output. */
export type RecipeParts = {
  readonly inputs: readonly { readonly id: ElementId; readonly multiplicity: number }[];
  readonly output: ElementId;
};

/** Every recipe's parts, read from the graph's edges, in graph order. */
export function recipeParts(graph: RecipeGraph): ReadonlyMap<RecipeId, RecipeParts> {
  const inputs = new Map<RecipeId, { id: ElementId; multiplicity: number }[]>();
  for (const { from, to, multiplicity } of graph.inputEdges)
    inputs.set(to, [...(inputs.get(to) ?? []), { id: from, multiplicity }]);
  const outputs = new Map(graph.outputEdges.map(({ from, to }) => [from, to]));
  return new Map(
    graph.recipes.map(({ id }) => [
      id,
      Object.freeze({ inputs: Object.freeze(inputs.get(id) ?? []), output: outputs.get(id)! }),
    ]),
  );
}

const unreachable: MaterialMetadata = Object.freeze({ reachable: false });

export function materialMetadata(
  graph: RecipeGraph,
  starters: readonly ElementId[],
  depths: GenerationDepths,
): ReadonlyMap<ElementId, MaterialMetadata> {
  const parts = recipeParts(graph);
  const producers = new Map<ElementId, RecipeId[]>();
  for (const [id, { output }] of parts)
    producers.set(output, [...(producers.get(output) ?? []), id]);

  const scores = new Map<ElementId, number>();
  const primary = new Map<ElementId, RecipeId>();
  for (const starter of starters) scores.set(starter, starterBaseScore);
  const ordered = graph.elements
    .map(({ id }) => ({ id, depth: depths.elements.get(id)! }))
    .flatMap(({ id, depth }) => (depth.reachable ? [{ id, generation: depth.generation }] : []))
    .filter(({ id }) => !scores.has(id))
    .sort((a, b) => a.generation - b.generation);
  for (const { id, generation } of ordered) {
    let best: { recipe: RecipeId; score: number } | undefined;
    for (const recipe of producers.get(id) ?? []) {
      const depth = depths.recipes.get(recipe)!;
      if (!depth.reachable || depth.generation !== generation) continue;
      const score =
        parts
          .get(recipe)!
          .inputs.reduce((sum, input) => sum + scores.get(input.id)! * input.multiplicity, 0) + 1;
      if (!best || score < best.score || (score === best.score && recipe < best.recipe))
        best = { recipe, score };
    }
    // A reachable non-starter always has a producing recipe at its own generation.
    scores.set(id, best!.score);
    primary.set(id, best!.recipe);
  }

  return new Map(
    graph.elements.map(({ id }) => {
      const depth = depths.elements.get(id)!;
      if (!depth.reachable) return [id, unreachable];
      return [
        id,
        Object.freeze({
          reachable: true,
          generation: depth.generation,
          baseScore: scores.get(id)!,
          primaryRecipe: primary.get(id),
        }),
      ];
    }),
  );
}
