import { describe, expect, it } from "vite-plus/test";
import { rematerial } from "../card-material";
import { standardDeck, type CardBlock } from "../cards";
import { dealerRegistry } from "../dealer";
import { GameRun } from "../game-run";
import { playSteps } from "../lifecycle/play-phases";
import { materialOf, type BlockMaterial } from "../materials";
import { Randomizer } from "../random";
import { demoRunRules, sandboxRunRules, type RunRules } from "../run-rules";
import { cellKey } from "../traits/attachable";
import { recipeSources } from "./recipe-step";

/**
 * The post-scoring recipe step in a committed play (#1533; doc/alchemy-poker.md, "Post-scoring
 * recipe step"). Fixture cards of existing Poker Blocks materials, with a small test recipe table
 * over them. Wood and steel have no reactions, so only the recipe step changes them.
 */
if (!recipeSources.has("test.alchemy"))
  recipeSources.register("test.alchemy", [
    { id: "wood+wood", ingredients: ["wood", "wood"], product: "steel" },
    // Would match the products of wood+wood: never in the same action.
    { id: "steel+steel", ingredients: ["steel", "steel"], product: "gold" },
  ]);
if (!playSteps.has("test.explode"))
  playSteps.register("test.explode", () => {
    throw new Error("test.explode");
  });

const alchemy = { id: "alchemyRecipeController", config: { recipes: "test.alchemy" } };
const base = sandboxRunRules(demoRunRules);
/** The Alchemy controller first, then the game's own playfield, as the mode composes it. */
const withAlchemy = (extra: RunRules["playfield"] = []): RunRules => ({
  ...base,
  playfield: [alchemy, ...(base.playfield ?? []), ...extra],
});

const card = (rank: string, suit: string, material: BlockMaterial): CardBlock =>
  rematerial(
    standardDeck.find(
      ({ traits }) => traits.identity!.rank === rank && traits.identity!.suit.name === suit,
    )!,
    material,
  );

/** A seeded, checkpointed run holding `hand`, as the run controller attaches randomness. */
const runWith = (rules: RunRules, hand: CardBlock[]) => {
  const opening = new GameRun(dealerRegistry, rules, standardDeck, () => 0);
  const randomizer = new Randomizer(7);
  const game = GameRun.fromSnapshot(
    dealerRegistry,
    rules,
    standardDeck,
    { ...opening.snapshot(), state: { ...opening.state, hand } },
    () => randomizer.next(),
  );
  game.attachRandomCheckpoints(randomizer);
  return { game, randomizer };
};

const sevens = (material: BlockMaterial, count: number) =>
  ["hearts", "clubs", "diamonds", "spades"]
    .slice(0, count)
    .map((suit) => card("7", suit, material));
const playLine = (game: GameRun, cards: readonly CardBlock[]) =>
  game.play({ cardId: cards[0].id, cardIds: cards.map(({ id }) => id) });
const materials = (game: GameRun) => game.state.field.map(({ block }) => materialOf(block));
const types = (game: GameRun) => game.actionFacts.map(({ type }) => type);

describe("the post-scoring recipe step (#1533)", () => {
  it("transforms a scoring pair, keeping each card's identity, rank, suit and cell", () => {
    const hand = sevens("wood", 2);
    const { game } = runWith(withAlchemy(), hand);
    expect(playLine(game, hand)).not.toBeNull();
    expect(materials(game)).toEqual(["steel", "steel"]);
    expect(
      game.state.field.map(({ block, cell }) => [
        block.id,
        block.traits.identity!.rank,
        block.traits.identity!.suit.name,
        cellKey(cell),
      ]),
    ).toEqual([
      [hand[0].id, "7", "hearts", "0,0,0"],
      [hand[1].id, "7", "clubs", "1,0,0"],
    ]);
  });

  it("scores the pre-transformation materials and leaves the committed score unchanged", () => {
    const plain = runWith(base, sevens("wood", 2));
    playLine(plain.game, sevens("wood", 2));
    const hand = sevens("wood", 2);
    const { game } = runWith(withAlchemy(), hand);
    playLine(game, hand);
    expect(game.state.round.score).toBe(plain.game.state.round.score);
    expect(game.lastScoredLines[0].line.blocks.map(materialOf)).toEqual(["wood", "wood"]);
  });

  it("emits block scored per contributor, then recipe applied before its material changes", () => {
    const hand = sevens("wood", 2);
    const { game } = runWith(withAlchemy(), hand);
    playLine(game, hand);
    const seen = types(game).filter((type) =>
      /^score\.(lineFinalized|blockScored|totalApplied)$|^play\.afterScore$|^alchemy\.|^block\.materialChanged$|^play\.completed$/.test(
        type,
      ),
    );
    expect(seen).toEqual([
      "score.lineFinalized",
      "score.blockScored",
      "score.blockScored",
      "score.totalApplied",
      "play.afterScore",
      "alchemy.recipeApplied",
      "block.materialChanged",
      "block.materialChanged",
      "play.completed",
    ]);
    const payload = (type: string) =>
      game.actionFacts.filter((fact) => fact.type === type).map(({ payload }) => payload);
    const points = game.lastScoredLines[0].points;
    expect(payload("score.blockScored")).toEqual(
      hand.map(({ id }) =>
        expect.objectContaining({
          blockId: id,
          line: { blockIds: hand.map((block) => block.id), hand: "pair", points },
        }),
      ),
    );
    expect(payload("alchemy.recipeApplied")).toEqual([
      expect.objectContaining({
        recipe: "wood+wood",
        row: { blockIds: hand.map(({ id }) => id), hand: "pair", points },
        blockIds: hand.map(({ id }) => id),
        ingredients: ["wood", "wood"],
        product: "steel",
      }),
    ]);
  });

  it("delivers the recipe payload frozen, so a subscriber can't change it", async () => {
    const { passiveTraits, createPassiveBlock } = await import("../passives");
    const refused: string[] = [];
    if (!passiveTraits.has("test.recipe-meddler"))
      passiveTraits.register("test.recipe-meddler", {
        id: "test.recipe-meddler",
        listensTo: ["alchemy.recipeApplied"],
        respond: (_block, event) => {
          const attempts = {
            row: () => (event.row!.blockIds as string[]).push("intruder"),
            blockIds: () => (event.blockIds as string[]).push("intruder"),
            ingredients: () => ((event.ingredients as unknown as string[])[0] = "gold"),
          };
          for (const [name, attempt] of Object.entries(attempts))
            try {
              attempt();
            } catch {
              refused.push(name);
            }
          return [];
        },
      });
    const hand = sevens("wood", 2);
    const rules = withAlchemy();
    const opening = new GameRun(dealerRegistry, rules, standardDeck, () => 0);
    const listener = createPassiveBlock("scrapper", "meddler.1");
    opening.installPassive({
      ...listener,
      traits: { ...listener.traits, passive: { traitId: "test.recipe-meddler" } },
    } as unknown as typeof listener);
    const game = GameRun.fromSnapshot(
      dealerRegistry,
      rules,
      standardDeck,
      { ...opening.snapshot(), state: { ...opening.snapshot().state, hand } },
      () => 0,
    );
    expect(playLine(game, hand)).not.toBeNull();
    expect(refused).toEqual(["row", "blockIds", "ingredients"]);
    const fact = game.actionFacts.find(({ type }) => type === "alchemy.recipeApplied")!;
    expect(fact.payload).toMatchObject({
      row: { blockIds: hand.map(({ id }) => id) },
      blockIds: hand.map(({ id }) => id),
      ingredients: ["wood", "wood"],
    });
  });

  it("gives a kicker no block-scored fact", () => {
    // A pair of sevens with a nine kicker: only the sevens contribute.
    const hand = [...sevens("wood", 2), card("9", "spades", "wood")];
    const { game } = runWith(withAlchemy(), hand);
    playLine(game, hand);
    const scored = game.actionFacts
      .filter(({ type }) => type === "score.blockScored")
      .map(({ payload }) => (payload as { blockId: string }).blockId);
    expect(scored).toEqual([hand[0].id, hand[1].id]);
    expect(materials(game)).toEqual(["steel", "steel", "wood"]);
  });

  it("never cascades: a product doesn't run a recipe in the same action", () => {
    const hand = sevens("wood", 4);
    const { game } = runWith(withAlchemy(), hand);
    playLine(game, hand);
    // Four of a kind: two disjoint wood pairs become steel; steel + steel would make gold.
    expect(materials(game)).toEqual(["steel", "steel", "steel", "steel"]);
    expect(types(game).filter((type) => type === "alchemy.recipeApplied")).toHaveLength(2);
  });

  it("breaks a tie between equally large choices with the session random source", () => {
    // Three of a kind: (0,1) or (1,2), one recipe either way, chosen by one draw.
    const chosen = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const hand = sevens("wood", 3);
      const rules = withAlchemy();
      const opening = new GameRun(dealerRegistry, rules, standardDeck, () => 0);
      const randomizer = new Randomizer(seed);
      const game = GameRun.fromSnapshot(
        dealerRegistry,
        rules,
        standardDeck,
        { ...opening.snapshot(), state: { ...opening.state, hand } },
        () => randomizer.next(),
      );
      playLine(game, hand);
      chosen.add(materials(game).join(","));
    }
    expect(chosen).toEqual(new Set(["steel,steel,wood", "wood,steel,steel"]));
  });

  it("rolls back the transformations, the draws and every fact when the action fails", () => {
    const hand = sevens("wood", 3);
    // A later post-score step fails after the recipe step has changed the blocks.
    const rules: RunRules = {
      ...base,
      playfield: [
        alchemy,
        {
          id: "materialEffectsController",
          config: { beforeScore: [], afterScore: ["test.explode"] },
        },
      ],
    };
    const { game, randomizer } = runWith(rules, hand);
    const before = game.state;
    const cursor = randomizer.checkpoint();
    expect(playLine(game, hand)).toBeNull();
    expect(game.actionFailure?.message).toBe("test.explode");
    expect(game.state).toBe(before);
    expect(randomizer.checkpoint()).toEqual(cursor);
    expect(types(game)).not.toContain("alchemy.recipeApplied");
  });

  it("restores the transformed materials from a save without replaying the step", () => {
    const hand = sevens("wood", 2);
    const { game } = runWith(withAlchemy(), hand);
    playLine(game, hand);
    const restored = GameRun.fromSnapshot(
      dealerRegistry,
      withAlchemy(),
      standardDeck,
      game.snapshot(),
      () => 0,
    );
    expect(materials(restored)).toEqual(["steel", "steel"]);
    expect(restored.actionFacts).toEqual([]);
  });

  it("fails at composition when the recipe source isn't registered", () => {
    expect(
      () =>
        new GameRun(
          dealerRegistry,
          { ...base, playfield: [{ id: "alchemyRecipeController", config: { recipes: "nope" } }] },
          standardDeck,
          () => 0,
        ),
    ).toThrow(/nope/);
  });

  it("does nothing without the controller", () => {
    const hand = sevens("wood", 2);
    const { game } = runWith(base, hand);
    playLine(game, hand);
    expect(materials(game)).toEqual(["wood", "wood"]);
    expect(types(game)).not.toContain("alchemy.recipeApplied");
  });
});
