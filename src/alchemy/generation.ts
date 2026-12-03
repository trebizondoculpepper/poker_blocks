/**
 * Generation depth and its cutoff (#1501; doc/alchemy-explorer.md, "Generation depth and
 * cutoff"). Pure derived queries over a recipe graph:
 *
 * - each starter has generation 0, even if a recipe also produces it;
 * - a recipe's generation is the larger of its two inputs' generations plus one, so a repeated
 *   ingredient counts once;
 * - any other element's generation is the minimum over the recipes that produce it.
 *
 * Generation is not score: nothing here computes or shows one.
 */
import type { ElementId, RecipeId } from "./records";
import type { RecipeGraph } from "./graph";

/** Whether something is reachable from the starters, and if so at which generation. */
export type Generation =
  | { readonly reachable: true; readonly generation: number }
  | { readonly reachable: false };

/** Every element and every recipe of the graph, each with an explicit generation. */
export type GenerationDepths = {
  readonly elements: ReadonlyMap<ElementId, Generation>;
  readonly recipes: ReadonlyMap<RecipeId, Generation>;
};

/** The initial configured cutoff (#1501); the limit is configuration, not a constant in code. */
export const defaultGenerationCutoff = 6;

const unreachable: Generation = Object.freeze({ reachable: false });
const at = (generation: number): Generation => Object.freeze({ reachable: true, generation });

/**
 * The least fixed point, computed level by level: once every element of generation g is known,
 * each recipe whose last unknown input was among them has generation g + 1, and an output first
 * reached then has generation g + 1, the minimum, because lower levels were finished first. Only
 * finite generations propagate, so a cycle needs no special case: one reached from outside gets
 * its generation through that recipe, and a closed one never gets one.
 */
export function generationDepths(
  graph: RecipeGraph,
  starters: readonly ElementId[],
): GenerationDepths {
  const consumers = new Map<ElementId, RecipeId[]>();
  const waiting = new Map<RecipeId, number>();
  for (const { from, to } of graph.inputEdges) {
    consumers.set(from, [...(consumers.get(from) ?? []), to]);
    waiting.set(to, (waiting.get(to) ?? 0) + 1);
  }
  const outputs = new Map<RecipeId, ElementId[]>();
  for (const { from, to } of graph.outputEdges)
    outputs.set(from, [...(outputs.get(from) ?? []), to]);

  const elements = new Map<ElementId, Generation>();
  const recipes = new Map<RecipeId, Generation>();
  let level: ElementId[] = [...new Set(starters)];
  for (const starter of level) elements.set(starter, at(0));
  for (let generation = 0; level.length > 0; generation++) {
    const next: ElementId[] = [];
    for (const element of level)
      for (const recipe of consumers.get(element) ?? []) {
        const remaining = waiting.get(recipe)! - 1;
        waiting.set(recipe, remaining);
        if (remaining > 0) continue;
        recipes.set(recipe, at(generation + 1));
        for (const output of outputs.get(recipe) ?? [])
          if (!elements.has(output)) {
            elements.set(output, at(generation + 1));
            next.push(output);
          }
      }
    level = next;
  }
  return {
    elements: new Map(graph.elements.map(({ id }) => [id, elements.get(id) ?? unreachable])),
    recipes: new Map(graph.recipes.map(({ id }) => [id, recipes.get(id) ?? unreachable])),
  };
}

/** What a cutoff keeps and the observed counts #1501 reports. */
export type CutoffSelection = {
  readonly cutoff: number;
  readonly elements: readonly ElementId[];
  readonly recipes: readonly RecipeId[];
  readonly counts: {
    /** Kept elements at each generation, index = generation, 0 to the cutoff. */
    readonly elementsByGeneration: readonly number[];
    readonly elementsKept: number;
    /** Reachable elements beyond the cutoff. */
    readonly elementsBeyondCutoff: number;
    readonly unreachableElements: number;
    readonly recipesKept: number;
    readonly recipesDropped: number;
  };
};

const within = (generation: Generation, cutoff: number) =>
  generation.reachable && generation.generation <= cutoff;

/**
 * Keeps every element and recipe whose generation is at most `cutoff`, in graph order. A kept
 * recipe therefore always produces a kept output, and unreachable elements are outside every
 * cutoff.
 */
export function withinCutoff(
  graph: RecipeGraph,
  depths: GenerationDepths,
  cutoff: number,
): CutoffSelection {
  const elements = graph.elements.filter(({ id }) => within(depths.elements.get(id)!, cutoff));
  const recipes = graph.recipes.filter(({ id }) => within(depths.recipes.get(id)!, cutoff));
  const elementsByGeneration = Array.from({ length: cutoff + 1 }, () => 0);
  for (const { id } of elements) {
    const generation = depths.elements.get(id)!;
    if (generation.reachable) elementsByGeneration[generation.generation]++;
  }
  const reachable = [...depths.elements.values()].filter(({ reachable }) => reachable).length;
  return {
    cutoff,
    elements: elements.map(({ id }) => id),
    recipes: recipes.map(({ id }) => id),
    counts: {
      elementsByGeneration,
      elementsKept: elements.length,
      elementsBeyondCutoff: reachable - elements.length,
      unreachableElements: graph.elements.length - reachable,
      recipesKept: recipes.length,
      recipesDropped: graph.recipes.length - recipes.length,
    },
  };
}
