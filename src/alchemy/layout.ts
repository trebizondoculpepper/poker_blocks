/**
 * Layered layout of a recipe graph (#1502; doc/alchemy-explorer.md, "Layout and rendering").
 * Pure and deterministic: each element sits in the column of its generation (unreachable
 * elements in a final column), each recipe junction half a column before its own generation,
 * between its inputs and its output, and the items of each column are ordered by the barycentre
 * of their already placed neighbours to reduce crossings. It knows nothing about drawing.
 */
import type { GenerationDepths } from "./generation";
import type { RecipeGraph } from "./graph";
import type { ElementId, RecipeId } from "./records";

export type Point = { readonly x: number; readonly y: number };
export type PlacedElement = Point & { readonly id: ElementId; readonly name: string };
export type PlacedRecipe = Point & { readonly id: RecipeId };
export type Arrow = { readonly from: Point; readonly to: Point };
export type InputArrow = Arrow & { readonly multiplicity: number };

export type RecipeGraphLayout = {
  readonly elements: readonly PlacedElement[];
  readonly recipes: readonly PlacedRecipe[];
  /** From an element's centre to a recipe junction's centre; renderers trim to the shapes. */
  readonly inputArrows: readonly InputArrow[];
  readonly outputArrows: readonly Arrow[];
  readonly width: number;
  readonly height: number;
};

/** Spacing in layout units: one generation's width, and one row in an element or recipe column. */
export const layoutSpacing = { generation: 320, elementRow: 44, recipeRow: 26, margin: 80 };

type Item = {
  key: string;
  column: number;
  row: number;
  order: number;
  neighbours: string[];
};

const elementKey = (id: ElementId) => `element:${id}`;
const recipeKey = (id: RecipeId) => `recipe:${id}`;

export function layoutRecipeGraph(graph: RecipeGraph, depths: GenerationDepths): RecipeGraphLayout {
  const generations = [...depths.elements.values(), ...depths.recipes.values()].flatMap(
    (generation) => (generation.reachable ? [generation.generation] : []),
  );
  const last = Math.max(0, ...generations) + 1;
  const columnOf = (generation: ReturnType<typeof depths.elements.get>) =>
    generation?.reachable ? generation.generation : last;

  const producers = new Map<ElementId, string[]>();
  for (const { from, to } of graph.outputEdges)
    producers.set(to, [...(producers.get(to) ?? []), recipeKey(from)]);
  const inputs = new Map<RecipeId, string[]>();
  for (const { from, to } of graph.inputEdges)
    inputs.set(to, [...(inputs.get(to) ?? []), elementKey(from)]);

  const items: Item[] = [
    ...graph.elements.map(({ id }, order) => ({
      key: elementKey(id),
      column: columnOf(depths.elements.get(id)) * 2,
      row: layoutSpacing.elementRow,
      order,
      neighbours: producers.get(id) ?? [],
    })),
    ...graph.recipes.map(({ id }, order) => ({
      key: recipeKey(id),
      column: columnOf(depths.recipes.get(id)) * 2 - 1,
      row: layoutSpacing.recipeRow,
      order: graph.elements.length + order,
      neighbours: inputs.get(id) ?? [],
    })),
  ];

  const placed = new Map<string, Point>();
  const columns = [...new Set(items.map(({ column }) => column))].sort((a, b) => a - b);
  let height = 0;
  for (const column of columns) {
    // Items with no placed neighbour keep graph order after the others.
    const barycentre = ({ neighbours }: Item) => {
      const ys = neighbours.flatMap((key) => [placed.get(key)?.y ?? []].flat());
      return ys.length > 0 ? ys.reduce((sum, y) => sum + y, 0) / ys.length : Infinity;
    };
    const ordered = items
      .filter((item) => item.column === column)
      .map((item) => ({ item, weight: barycentre(item) }))
      .sort((a, b) => Math.sign(a.weight - b.weight || 0) || a.item.order - b.item.order);
    ordered.forEach(({ item }, index) => {
      const y = layoutSpacing.margin + index * item.row;
      placed.set(item.key, {
        x: layoutSpacing.margin + (column * layoutSpacing.generation) / 2,
        y,
      });
      height = Math.max(height, y);
    });
  }

  const at = (key: string) => placed.get(key)!;
  return {
    elements: graph.elements.map(({ id, name }) => ({ id, name, ...at(elementKey(id)) })),
    recipes: graph.recipes.map(({ id }) => ({ id, ...at(recipeKey(id)) })),
    inputArrows: graph.inputEdges.map(({ from, to, multiplicity }) => ({
      from: at(elementKey(from)),
      to: at(recipeKey(to)),
      multiplicity,
    })),
    outputArrows: graph.outputEdges.map(({ from, to }) => ({
      from: at(recipeKey(from)),
      to: at(elementKey(to)),
    })),
    width: layoutSpacing.margin * 2 + Math.max(0, ...columns) * (layoutSpacing.generation / 2),
    height: height + layoutSpacing.margin,
  };
}
