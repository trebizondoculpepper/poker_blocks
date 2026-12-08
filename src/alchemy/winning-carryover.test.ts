import { describe, expect, it } from "vite-plus/test";
import { rematerial } from "../card-material";
import { standardDeck, type CardBlock } from "../cards";
import { dealerRegistry, roundOutcome } from "../dealer";
import { GameRun } from "../game-run";
import type { ModeTraits } from "../game-modes";
import type { EventEnvelope } from "../lifecycle/action";
import { materialOf, type BlockMaterial } from "../materials";
import { baseRunRules } from "../mode-trait-rules";
import { Randomizer } from "../random";
import type { RunRules } from "../run-rules";
import { loadRun, saveRun, type SaveStorage } from "../save";
import { alchemyRecipeSource } from "./recipe-source";
import { recipeSources } from "./recipe-step";

/**
 * Alchemy Poker's winning action and material carryover (#1509; doc/alchemy-poker.md, "Lifecycle
 * and carryover", "First test slice"). The mode's configured recipe table is a committed fixture
 * over existing Poker Blocks materials:
 *
 * - steel has a known scoring effect (×1.25), and steel + steel makes wood;
 * - wood + wood would make gold, but a product never runs a recipe in the same action.
 *
 * The run is composed through the mode's traits (`alchemyRecipes`, `stageWonGrants`), and its
 * rules come from `baseRunRules`, as the run controller builds them.
 */
const catalogue = "test.winning-carryover";
if (!recipeSources.has(alchemyRecipeSource(catalogue)))
  recipeSources.register(alchemyRecipeSource(catalogue), [
    { id: "steel+steel", ingredients: ["steel", "steel"], product: "wood" },
    { id: "wood+wood", ingredients: ["wood", "wood"], product: "gold" },
  ]);

const traits = (extra: Partial<ModeTraits>): ModeTraits => ({
  onLoad: "resume",
  save: { key: "test.winning-carryover" },
  music: { style: "ordinary" },
  stageWonGrants: [],
  ...extra,
});
const alchemyMode = { traits: traits({ alchemyRecipes: { catalogue } }) };
const plainMode = { traits: traits({}) };

/** The mode's rules with the first stage's target set, so one play decides it. */
const withTarget = (mode: { traits: ModeTraits }, targetScore: number): RunRules => {
  const rules = baseRunRules(mode);
  return { ...rules, stage: (round, kind) => ({ ...rules.stage(round, kind), targetScore }) };
};

const card = (rank: string, suit: string, material: BlockMaterial): CardBlock =>
  rematerial(
    standardDeck.find(
      ({ traits }) => traits.identity!.rank === rank && traits.identity!.suit.name === suit,
    )!,
    material,
  );
const pair = (material: BlockMaterial) => [
  card("7", "hearts", material),
  card("7", "clubs", material),
];

/**
 * A seeded, checkpointed run holding `hand`, dealt from a deck that holds those very cards, so a
 * save resolves their ids and every card stays accounted for.
 */
const runWith = (rules: RunRules, hand: readonly CardBlock[]) => {
  const deck = standardDeck.map((block) => hand.find(({ id }) => id === block.id) ?? block);
  const opening = new GameRun(dealerRegistry, rules, deck, () => 0);
  const randomizer = new Randomizer(7);
  const game = GameRun.fromSnapshot(
    dealerRegistry,
    rules,
    deck,
    {
      ...opening.snapshot(),
      state: {
        ...opening.state,
        deck: [...opening.state.deck, ...opening.state.hand].filter(
          ({ id }) => !hand.some((block) => block.id === id),
        ),
        hand: [...hand],
      },
    },
    () => randomizer.next(),
  );
  game.attachRandomCheckpoints(randomizer);
  return { game, deck };
};

const playPair = (game: GameRun, hand: readonly CardBlock[]) =>
  game.play({ cardId: hand[0].id, cardIds: hand.map(({ id }) => id) });
const fieldMaterials = (game: GameRun) => game.state.field.map(({ block }) => materialOf(block));

/** The score a pair of `material` makes on its own, with no recipes composed. */
const plainScore = (material: BlockMaterial) => {
  const hand = pair(material);
  const { game } = runWith(withTarget(plainMode, 1_000_000), hand);
  playPair(game, hand);
  return game.state.round.score;
};

/** A run whose first stage is won by exactly the steel pair's score. */
const winningRun = () => {
  const target = plainScore("steel");
  const hand = pair("steel");
  const rules = withTarget(alchemyMode, target);
  const { game, deck } = runWith(rules, hand);
  const published: (readonly EventEnvelope[])[] = [];
  game.onCommitted((facts) => published.push(facts));
  expect(playPair(game, hand)).not.toBeNull();
  return { game, deck, hand, rules, target, published };
};

describe("Alchemy Poker: winning transformation and material carryover (#1509)", () => {
  it("scores the winning row from its pre-transformation materials", () => {
    // Steel's own effect: its pair outscores a pair of the product, so only steel can win.
    expect(plainScore("steel")).toBeGreaterThan(plainScore("wood"));
    const { game, target } = winningRun();
    expect(game.state.round.score).toBe(target);
    expect(roundOutcome(game.state)).toBe("won");
    expect(game.lastScoredLines[0].line.blocks.map(materialOf)).toEqual(["steel", "steel"]);
  });

  it("commits both changed materials before the stage completes, with no second recipe", () => {
    const { game } = winningRun();
    // Wood, not gold: wood + wood would match the products, but never in the same action.
    expect(fieldMaterials(game)).toEqual(["wood", "wood"]);
    const types = game.actionFacts.map(({ type }) => type);
    const applied = types.filter((type) => type === "alchemy.recipeApplied");
    expect(applied).toHaveLength(1);
    expect(types.lastIndexOf("score.blockScored")).toBeLessThan(
      types.indexOf("alchemy.recipeApplied"),
    );
    expect(types.indexOf("alchemy.recipeApplied")).toBeLessThan(types.indexOf("stage.won"));
  });

  it("carries both changed materials into the next level", () => {
    const { game, hand } = winningRun();
    expect(game.advance()).toBe(true);
    expect(game.leaveShop()).toBe(true);
    expect(game.inStage).toBe(true);
    const carried = [...game.state.deck, ...game.state.hand].filter(({ id }) =>
      hand.some((block) => block.id === id),
    );
    expect(carried.map(({ id }) => id).sort()).toEqual(hand.map(({ id }) => id).sort());
    expect(carried.map(materialOf)).toEqual(["wood", "wood"]);
  });

  it("restores the changed materials from a save without replaying the recipe", () => {
    const { game, deck, rules, hand } = winningRun();
    const data = new Map<string, string>();
    const storage: SaveStorage = {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => void data.set(key, value),
      removeItem: (key) => void data.delete(key),
    };
    expect(saveRun(storage, game.snapshot(), "test.winning-carryover")).toBe(true);
    const loaded = loadRun(storage, deck, dealerRegistry, "test.winning-carryover");
    expect(loaded).not.toBeNull();
    const restored = GameRun.fromSnapshot(dealerRegistry, rules, deck, loaded!, () => 0);
    expect(fieldMaterials(restored)).toEqual(["wood", "wood"]);
    expect(restored.actionFacts).toEqual([]);
    expect(roundOutcome(restored.state)).toBe("won");
    // Restored on its won stage, it still moves on with what it carried.
    expect(restored.advance()).toBe(true);
    expect(restored.leaveShop()).toBe(true);
    const carried = [...restored.state.deck, ...restored.state.hand].filter(({ id }) =>
      hand.some((block) => block.id === id),
    );
    expect(carried.map(materialOf)).toEqual(["wood", "wood"]);
  });

  it("publishes captured facts once, after the model has decided, for presentation", () => {
    const { game, hand, published } = winningRun();
    // Presentation hears the committed action once, already won: nothing it plays decides it.
    expect(published).toHaveLength(1);
    const [facts] = published;
    expect(facts).toBe(game.actionFacts);
    const recipe = facts.find(({ type }) => type === "alchemy.recipeApplied")!;
    // The captured fact still describes the row as scored, while the model has moved on.
    expect(recipe.payload).toMatchObject({
      recipe: "steel+steel",
      blockIds: hand.map(({ id }) => id),
      ingredients: ["steel", "steel"],
      product: "wood",
    });
    expect(Object.isFrozen((recipe.payload as { ingredients: unknown }).ingredients)).toBe(true);
    // The result follows the action's own facts (stage.won last of the decision), so the existing
    // required-scope gate for result entry applies unchanged; no recipe fact comes after it.
    const types = facts.map(({ type }) => type);
    expect(types.indexOf("stage.won")).toBeGreaterThan(types.lastIndexOf("alchemy.recipeApplied"));
  });
});
