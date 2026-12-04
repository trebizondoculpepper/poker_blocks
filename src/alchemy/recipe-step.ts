/**
 * The Alchemy Poker post-scoring recipe step (#1533; doc/alchemy-poker.md, "Post-scoring recipe
 * step"). A model controller trait, `alchemyRecipeController`, configured with a registered recipe
 * source, attaches the `alchemy-recipes` after-score step. Once per play the step reads the
 * action's captured scored rows, chooses recipes with the pure selector and the session random
 * source, and for each choice emits `alchemy.recipeApplied` and then changes both blocks through
 * the authoritative material change, which keeps rank, suit and cell and emits each block's
 * `block.materialChanged`. It never reads the working field to select, so a product can't start
 * another recipe in the same action. It never names a material, mode or recipe.
 */
import { changeMaterialCommitted } from "../card-material";
import { Registry } from "../core/registry";
import { captured } from "../lifecycle/action";
import { playfieldControllers, playSteps } from "../lifecycle/play-phases";
import type { GameEvent } from "../passives";
import { chooseRecipes, type MaterialRecipe } from "./recipe-matching";

/** Recipe tables by registered name; a mode's controller configuration names one. */
export const recipeSources = new Registry<readonly MaterialRecipe[]>("recipe source");

export type AlchemyRecipeControllerConfig = { readonly recipes: string };

const recipeStep = "alchemy-recipes";

/** Resolves its recipe source as it attaches, so an unknown source fails at composition. */
playfieldControllers.register("alchemyRecipeController", (config) => ({
  beforeScore: [],
  afterScore: [recipeStep],
  stepConfig: new Map([
    [recipeStep, recipeSources.get((config as AlchemyRecipeControllerConfig).recipes)],
  ]),
}));

playSteps.register(recipeStep, (context, config) => {
  const recipes = config as readonly MaterialRecipe[];
  const rows = context.scoring;
  const events: GameEvent[] = [];
  for (const choice of chooseRecipes(rows, recipes, context.random)) {
    const { blockIds, hand, points } = rows[choice.row];
    // Captured and deeply frozen before delivery, so no subscriber can change the recorded
    // recipe context (an immutable lifecycle fact, doc/alchemy-poker.md; Codex, #1544).
    events.push({
      type: "alchemy.recipeApplied",
      recipe: choice.recipe,
      row: captured({ blockIds: [...blockIds], hand, points }),
      blockIds: captured([...choice.blockIds]),
      ingredients: captured(choice.ingredients),
      product: choice.product,
    });
    for (const id of choice.blockIds) {
      const changed = changeMaterialCommitted(context.target.state, id, choice.product);
      if (!changed) continue;
      context.target.update(changed.state);
      events.push(...changed.events);
    }
  }
  return events;
});
