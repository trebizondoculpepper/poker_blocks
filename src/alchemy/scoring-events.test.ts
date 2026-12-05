import { describe, expect, it } from "vite-plus/test";
import { rematerial } from "../card-material";
import { standardDeck, type CardBlock } from "../cards";
import { dealerRegistry } from "../dealer";
import { GameRun } from "../game-run";
import type { EventEnvelope } from "../lifecycle/action";
import { playSteps } from "../lifecycle/play-phases";
import { materialOf, type BlockMaterial } from "../materials";
import { Randomizer } from "../random";
import { demoRunRules, sandboxRunRules, type RunRules } from "../run-rules";
import { cellKey } from "../traits/attachable";
import { recipeSources } from "./recipe-step";

/**
 * Alchemy Poker acceptance tests: registered scoring and recipe events (#1508; doc/alchemy-poker.md,
 * "Post-scoring recipe step"). Real Poker Blocks materials (wood, paper, steel, gold) with a
 * deterministic test recipe table, played through the registered lifecycle of a committed run.
 * The board, built one play at a time:
 *
 *     y=1   D (7♣ wood)   C (9♣ paper)
 *     y=0   A (7♥ wood)   B (2♠ paper)
 *
 * Every action scores the whole field, so playing D finalizes four rows, in discovery order (X,
 * then Y): A–B and D–C (high cards: only the higher card contributes), A–D (a pair of sevens: both
 * contribute, and wood + wood is a recipe) and B–C (a high card).
 */
if (!recipeSources.has("test.acceptance"))
  recipeSources.register("test.acceptance", [
    { id: "wood+wood", ingredients: ["wood", "wood"], product: "steel" },
    // A valid follow-up for wood + wood's products: only on a later scoring action.
    { id: "steel+steel", ingredients: ["steel", "steel"], product: "gold" },
  ]);
const armed = { fail: false };
if (!playSteps.has("test.fail-when-armed"))
  playSteps.register("test.fail-when-armed", () => {
    if (armed.fail) throw new Error("test.fail-when-armed");
    return [];
  });

const base = sandboxRunRules(demoRunRules);
const rules: RunRules = {
  ...base,
  playfield: [
    { id: "alchemyRecipeController", config: { recipes: "test.acceptance" } },
    ...(base.playfield ?? []),
  ],
};
// The game's own after-score steps, then one that fails on demand, after the recipe step.
const withFailure: RunRules = {
  ...rules,
  playfield: rules.playfield!.map((controller) =>
    controller.id === "materialEffectsController"
      ? {
          ...controller,
          config: {
            ...(controller.config as object),
            afterScore: [
              ...(controller.config as { afterScore: string[] }).afterScore,
              "test.fail-when-armed",
            ],
          },
        }
      : controller,
  ),
};

const card = (rank: string, suit: string, material: BlockMaterial): CardBlock =>
  rematerial(
    standardDeck.find(
      ({ traits }) => traits.identity!.rank === rank && traits.identity!.suit.name === suit,
    )!,
    material,
  );
const A = card("7", "hearts", "wood");
const B = card("2", "spades", "paper");
const C = card("9", "clubs", "paper");
const D = card("7", "clubs", "wood");
const E = card("7", "diamonds", "wood");

/** A seeded, checkpointed run holding the fixture hand, with A, B and C already on the board. */
function board() {
  const opening = new GameRun(dealerRegistry, withFailure, standardDeck, () => 0);
  const randomizer = new Randomizer(11);
  const game = GameRun.fromSnapshot(
    dealerRegistry,
    withFailure,
    standardDeck,
    { ...opening.snapshot(), state: { ...opening.state, hand: [A, B, C, D, E] } },
    () => randomizer.next(),
  );
  game.attachRandomCheckpoints(randomizer);
  expect(game.play({ cardId: A.id })).not.toBeNull();
  expect(game.play({ cardId: B.id, targetId: A.id, face: "east" })).not.toBeNull();
  expect(game.play({ cardId: C.id, targetId: B.id, face: "up" })).not.toBeNull();
  const committed: (readonly EventEnvelope[])[] = [];
  game.onCommitted((facts) => committed.push(facts));
  return { game, randomizer, committed };
}
const playD = (game: GameRun) => game.play({ cardId: D.id, targetId: C.id, face: "west" });

const materialAt = (game: GameRun) =>
  Object.fromEntries(
    game.state.field.map(({ block, cell }) => [cellKey(cell), materialOf(block)]),
  ) as Record<string, BlockMaterial>;
const ofType = (facts: readonly EventEnvelope[], type: string) =>
  facts.filter((fact) => fact.type === type);
const deeplyFrozen = (value: unknown): boolean =>
  typeof value !== "object" ||
  value === null ||
  (Object.isFrozen(value) && Object.values(value).every(deeplyFrozen));

describe("Alchemy Poker: registered scoring and recipe events (#1508)", () => {
  it("finalizes every row of the field once per action, in discovery order", () => {
    const { game } = board();
    expect(playD(game)).not.toBeNull();
    const rows = ofType(game.actionFacts, "score.lineFinalized").map(
      ({ payload }) => (payload as { cardIds: string[] }).cardIds,
    );
    expect(rows).toEqual([
      [A.id, B.id],
      [D.id, C.id],
      [A.id, D.id],
      [B.id, C.id],
    ]);
  });

  it("emits one block-scored event per contributor, right after its row", () => {
    const { game } = board();
    playD(game);
    const scoring = game.actionFacts
      .filter(({ type }) => type === "score.lineFinalized" || type === "score.blockScored")
      .map(({ type, payload }) =>
        type === "score.lineFinalized"
          ? `row ${(payload as { cardIds: string[] }).cardIds.join(",")}`
          : `block ${(payload as { blockId: string }).blockId}`,
      );
    // A high card's kicker gets none: B in A–B and B–C, D in D–C.
    expect(scoring).toEqual([
      `row ${A.id},${B.id}`,
      `block ${A.id}`,
      `row ${D.id},${C.id}`,
      `block ${C.id}`,
      `row ${A.id},${D.id}`,
      `block ${A.id}`,
      `block ${D.id}`,
      `row ${B.id},${C.id}`,
      `block ${C.id}`,
    ]);
    const pair = ofType(game.actionFacts, "score.blockScored").at(-2)!.payload as {
      line: { blockIds: string[]; hand: string; points: number };
    };
    const pairRow = game.lastScoredLines.find(({ hand }) => hand === "pair")!;
    expect(pair.line).toEqual({ blockIds: [A.id, D.id], hand: "pair", points: pairRow.points });
  });

  it("emits one recipe-applied event per pair, after the total and before its material facts", () => {
    const { game } = board();
    playD(game);
    const order = game.actionFacts
      .map(({ type }) => type)
      .filter((type) =>
        ["score.totalApplied", "alchemy.recipeApplied", "block.materialChanged"].includes(type),
      );
    expect(order).toEqual([
      "score.totalApplied",
      "alchemy.recipeApplied",
      "block.materialChanged",
      "block.materialChanged",
    ]);
    const [recipe] = ofType(game.actionFacts, "alchemy.recipeApplied");
    expect(recipe.payload).toMatchObject({
      recipe: "wood+wood",
      row: { blockIds: [A.id, D.id], hand: "pair" },
      blockIds: [A.id, D.id],
      ingredients: ["wood", "wood"],
      product: "steel",
    });
  });

  it("gives each transformed block its own material fact, matching the recipe", () => {
    const { game } = board();
    playD(game);
    const changes = ofType(game.actionFacts, "block.materialChanged").map(({ payload }) => {
      const { blockId, transition } = payload as {
        blockId: string;
        transition: { from: { material: string }; to: { material: string } };
      };
      return [blockId, transition.from.material, transition.to.material];
    });
    expect(changes).toEqual([
      [A.id, "wood", "steel"],
      [D.id, "wood", "steel"],
    ]);
    // Rank, suit and cell are kept; the kicker and the high card's blocks are untouched.
    expect(materialAt(game)).toEqual({
      "0,0,0": "steel",
      "1,0,0": "paper",
      "1,1,0": "paper",
      "0,1,0": "steel",
    });
  });

  it("records every scoring and recipe payload deeply frozen", () => {
    const { game } = board();
    playD(game);
    for (const type of ["score.lineFinalized", "score.blockScored", "alchemy.recipeApplied"])
      for (const { payload } of ofType(game.actionFacts, type))
        expect(deeplyFrozen(payload)).toBe(true);
  });

  it("commits no event, material or draw when the action fails", () => {
    const { game, randomizer, committed } = board();
    const before = game.state;
    const cursor = randomizer.checkpoint();
    armed.fail = true;
    try {
      expect(playD(game)).toBeNull();
    } finally {
      armed.fail = false;
    }
    expect(game.actionFailure?.message).toBe("test.fail-when-armed");
    expect(committed).toEqual([]);
    expect(game.state).toBe(before);
    expect(randomizer.checkpoint()).toEqual(cursor);
    // The same play then commits normally.
    expect(playD(game)).not.toBeNull();
    expect(committed).toHaveLength(1);
    expect(ofType(committed[0], "alchemy.recipeApplied")).toHaveLength(1);
  });

  it("leaves a valid follow-up recipe for the next scoring action", () => {
    const { game } = board();
    playD(game);
    // Steel + steel is now a valid recipe on A–D, but nothing ran it in the same action.
    expect(materialAt(game)["0,0,0"]).toBe("steel");
    expect(ofType(game.actionFacts, "alchemy.recipeApplied")).toHaveLength(1);
    // The next action scores A–D–E as three of a kind: steel + steel runs then.
    expect(game.play({ cardId: E.id, targetId: D.id, face: "up" })).not.toBeNull();
    const [followUp] = ofType(game.actionFacts, "alchemy.recipeApplied");
    expect(followUp.payload).toMatchObject({
      recipe: "steel+steel",
      blockIds: [A.id, D.id],
      product: "gold",
    });
    expect(materialAt(game)).toMatchObject({ "0,0,0": "gold", "0,1,0": "gold", "0,2,0": "wood" });
  });
});
