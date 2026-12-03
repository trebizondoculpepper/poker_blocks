/**
 * Alchemy Poker recipe selection (#1507; doc/alchemy-poker.md, "Scoring and recipes"). Pure
 * evaluation that supplies candidate results: given the finalized scored rows of an action, it
 * chooses which pairs of contributing blocks run a recipe. Applying the choice to the committed
 * action belongs to the configured Alchemy model trait (doc/alchemy-poker.md, "Lifecycle and
 * carryover"); `transformedField` is the pure result that trait commits.
 *
 * - Only blocks that contributed to a row's scored hand are eligible; kickers never join.
 * - A recipe needs two contributors that are neighbours in board order along the row.
 * - Each row takes a maximum-size set of recipes whose pairs share no block, choosing randomly
 *   among equally large sets with the supplied (session) random source.
 * - Rows resolve highest finalized score first (ties in discovery order); an earlier row has
 *   first use of a shared block, and a later row may still use what is left.
 */
import { changedMaterial } from "../card-material";
import type { CardBlock } from "../cards";
import type { PlacedBlock } from "../game-state";
import { materialOf, type BlockMaterial } from "../materials";

/** A recipe over real block materials: two unordered ingredient slots and one product. */
export type MaterialRecipe = {
  readonly id: string;
  readonly ingredients: readonly [BlockMaterial, BlockMaterial];
  readonly product: BlockMaterial;
};

/** One finalized scored row, as scoring reports it: its blocks in board order. */
export type ScoredRow = {
  readonly blocks: readonly CardBlock[];
  readonly contributingIds: readonly string[];
  readonly points: number;
};

/** A chosen recipe: the row it ran in (index into the rows given), both blocks and the product. */
export type RecipeChoice = {
  readonly row: number;
  readonly recipe: string;
  readonly blockIds: readonly [string, string];
  readonly ingredients: readonly [BlockMaterial, BlockMaterial];
  readonly product: BlockMaterial;
};

const pairKey = (a: string, b: string) => (a <= b ? `${a}+${b}` : `${b}+${a}`);

/** Looks recipes up by their unordered ingredient pair. */
export function recipeBook(recipes: readonly MaterialRecipe[]) {
  const byPair = new Map(recipes.map((recipe) => [pairKey(...recipe.ingredients), recipe]));
  return (a: BlockMaterial, b: BlockMaterial) => byPair.get(pairKey(a, b));
}

/** Every maximum-size set of non-overlapping candidates, each as candidate indexes in order. */
function maximumSets(candidates: readonly { left: number }[]): number[][] {
  let best: number[][] = [[]];
  const extend = (from: number, chosen: number[], lastLeft: number) => {
    for (let index = from; index < candidates.length; index++) {
      // Neighbouring pairs (i, i+1) and (i+1, i+2) share a block.
      if (candidates[index].left <= lastLeft + 1) continue;
      const next = [...chosen, index];
      if (next.length > best[0].length) best = [next];
      else if (next.length === best[0].length) best.push(next);
      extend(index + 1, next, candidates[index].left);
    }
  };
  extend(0, [], -2);
  return best;
}

/** Chooses the recipes an action's scored rows run, in the order they resolve. */
export function chooseRecipes(
  rows: readonly ScoredRow[],
  recipes: readonly MaterialRecipe[],
  random: () => number,
): RecipeChoice[] {
  const lookup = recipeBook(recipes);
  const used = new Set<string>();
  const choices: RecipeChoice[] = [];
  const order = rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => b.row.points - a.row.points || a.index - b.index);
  for (const { row, index } of order) {
    const contributing = new Set(row.contributingIds);
    const eligible = (block: CardBlock) => contributing.has(block.id) && !used.has(block.id);
    const candidates = row.blocks.slice(0, -1).flatMap((left, position) => {
      const right = row.blocks[position + 1];
      const recipe =
        eligible(left) && eligible(right) && lookup(materialOf(left), materialOf(right));
      return recipe ? [{ left: position, recipe, blocks: [left, right] as const }] : [];
    });
    const sets = maximumSets(candidates);
    const chosen = sets[sets.length > 1 ? Math.floor(random() * sets.length) : 0];
    for (const { recipe, blocks } of chosen.map((candidate) => candidates[candidate])) {
      for (const block of blocks) used.add(block.id);
      choices.push({
        row: index,
        recipe: recipe.id,
        blockIds: [blocks[0].id, blocks[1].id],
        ingredients: [materialOf(blocks[0]), materialOf(blocks[1])],
        product: recipe.product,
      });
    }
  }
  return choices;
}

/**
 * The field after the chosen recipes: each matched block's material replaced by its recipe's
 * product, keeping its rank, suit and cell; every other block unchanged. The material is
 * recomposed (doc/game-architecture.md, "Permanent material change"): state scoped to the old
 * material (countdown, doneness) is cleared, its traits leave and the product's arrive, so no
 * ingredient behaviour lingers.
 */
export function transformedField(
  field: readonly PlacedBlock[],
  choices: readonly RecipeChoice[],
): PlacedBlock[] {
  const products = new Map(
    choices.flatMap(({ blockIds, product }) => blockIds.map((id) => [id, product] as const)),
  );
  return field.map((placed) => {
    const product = products.get(placed.block.id);
    if (!product) return placed;
    return { ...placed, block: changedMaterial(placed.block, product) };
  });
}
