import { describe, expect, it } from "vite-plus/test";
import { rematerial } from "../card-material";
import { standardDeck, type CardBlock } from "../cards";
import { dealerRegistry } from "../dealer";
import { GameRun } from "../game-run";
import { getMaterialDefinition, materialOf, type BlockMaterial } from "../materials";
import { baseRunRules } from "../mode-trait-rules";
import { loadRun, saveRun, type SaveStorage } from "../save";
import { prepareMode } from "../mode-preparations";
import { Randomizer } from "../random";
import type { RunRules } from "../run-rules";
import type { AlchemyMaterialsTrait } from "./mode-materials";
import { alchemyRecipeSource } from "./recipe-source";
import { alchemyPlayfieldId } from "./playfield-materials";
import { recipeSources } from "./recipe-step";

/**
 * The `alchemyMaterials` mode trait (#1534; doc/alchemy-poker.md, "Prototype playfield materials
 * and card faces"), on the committed fixture catalogue: its preparation installs neutral playfield
 * materials and registers their recipes, and its rules run them after scoring.
 */
const trait: AlchemyMaterialsTrait = {
  catalogue: "fixture",
  cutoff: 6,
  playfield: {
    mass: { effective: 1, rationale: "test" },
    acoustics: { character: "plain", hardness: 3, attach: "material.attach.wood" },
    transitionSound: "material.attach.wood",
    appearanceOf: "paper",
  },
};
const mode = {
  traits: {
    save: { key: "test" },
    alchemyMaterials: trait,
    alchemyRecipes: { catalogue: "fixture" },
  },
} as Parameters<typeof baseRunRules>[0];
const id = (material: string) => alchemyPlayfieldId("fixture", material);

// A fake decoder: the fixture's one test asset decodes to a stand-in image.
const decoded = { width: 32, height: 32 } as unknown as CanvasImageSource;

// Two overlapping requests, as two quick resets make: both await the one installation.
const prepared = (async () => {
  const { prepareAlchemyMaterials } = await import("./mode-materials");
  await Promise.all([
    prepareAlchemyMaterials(trait, async () => decoded),
    prepareAlchemyMaterials(trait, async () => decoded),
  ]);
})();

const card = (rank: string, suit: string, material: BlockMaterial): CardBlock =>
  rematerial(
    standardDeck.find(
      ({ traits }) => traits.identity!.rank === rank && traits.identity!.suit.name === suit,
    )!,
    material,
  );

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
  return game;
};

describe("Alchemy materials on the playfield (#1534)", () => {
  it("installs every reachable material within the cutoff as a neutral, namespaced material", async () => {
    await prepared;
    const water = getMaterialDefinition(id("water"));
    expect(water).toMatchObject({
      name: "Water",
      materialFamily: id("water"),
      cardFace: "rankSuitAndArtwork",
      cardArtwork: { caption: "Water", paint: expect.any(Function) },
      payloadEligible: false,
      releaseStatus: { provisional: {} },
    });
    expect(water.scoringModifier).toBeUndefined();
    expect(water.reactions).toBeUndefined();
    // No artwork: the face shows the material's name.
    expect(getMaterialDefinition(id("steam")).cardArtwork).toEqual({
      paint: undefined,
      caption: "Steam",
    });
    // Unreachable from the starters: outside every cutoff.
    expect(() => getMaterialDefinition(id("ghost"))).toThrow(/Unknown material/);
    // The Poker Blocks material of the same name is untouched.
    expect(getMaterialDefinition("water" as BlockMaterial).id).toBe("water");
  });

  it("registers the catalogue's recipes in playfield ids, and prepares only once", async () => {
    await prepared;
    const recipes = recipeSources.get(alchemyRecipeSource("fixture"));
    expect(recipes).toContainEqual({
      id: "fire+water>steam",
      ingredients: [id("fire"), id("water")],
      product: id("steam"),
    });
    expect(recipes.some(({ product }) => product === id("ghost"))).toBe(false);
    await prepareMode(mode);
    expect(recipeSources.get(alchemyRecipeSource("fixture"))).toBe(recipes);
  });

  it("puts the recipe controller first on the playfield", () => {
    expect(baseRunRules(mode).playfield?.[0]).toEqual({
      id: "alchemyRecipeController",
      config: { recipes: alchemyRecipeSource("fixture") },
    });
  });

  it("transforms a winning pair before the stage completes and keeps it on restore", async () => {
    await prepared;
    const rules: RunRules = {
      ...baseRunRules(mode),
      stage: (round, kind) => ({ ...baseRunRules(mode).stage(round, kind), targetScore: 1 }),
    };
    const hand = [card("7", "hearts", id("fire")), card("7", "clubs", id("water"))];
    const game = runWith(rules, hand);
    expect(
      game.play({ cardId: hand[0].id, cardIds: hand.map((block) => block.id) }),
    ).not.toBeNull();
    expect(game.state.field.map(({ block }) => materialOf(block))).toEqual([
      id("steam"),
      id("steam"),
    ]);
    const types = game.actionFacts.map(({ type }) => type);
    expect(types.indexOf("alchemy.recipeApplied")).toBeLessThan(types.indexOf("stage.won"));
    const restored = GameRun.fromSnapshot(
      dealerRegistry,
      rules,
      standardDeck,
      game.snapshot(),
      () => 0,
    );
    expect(restored.state.field.map(({ block }) => materialOf(block))).toEqual([
      id("steam"),
      id("steam"),
    ]);
    expect(restored.actionFacts).toEqual([]);
    // The next level keeps them: the cards carry their material back into the deck.
    expect(restored.advance()).toBe(true);
    expect(restored.leaveShop()).toBe(true);
    const carried = [...restored.state.deck, ...restored.state.hand].filter(({ id: cardId }) =>
      hand.some((block) => block.id === cardId),
    );
    // (This fixture's hand reuses deck card ids, so each card may appear twice; every copy of a
    // transformed card id carries the product.)
    expect(carried.length).toBeGreaterThanOrEqual(2);
    expect(new Set(carried.map(materialOf))).toEqual(new Set([id("steam")]));
  });

  it("restores a transformed card through a real save and load (#1570 review)", async () => {
    await prepared;
    const rules: RunRules = {
      ...baseRunRules(mode),
      stage: (round, kind) => ({ ...baseRunRules(mode).stage(round, kind), targetScore: 1000 }),
    };
    const hand = [card("7", "hearts", id("fire")), card("7", "clubs", id("water"))];
    // The deck the run is dealt from holds these very cards, so the save resolves their ids.
    const deck = standardDeck.map(
      (block) => hand.find(({ id: cardId }) => cardId === block.id) ?? block,
    );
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
          // Every card stays accounted for: the opening hand goes back to the deck.
          deck: [...opening.state.deck, ...opening.state.hand].filter(
            ({ id: cardId }) => !hand.some((b) => b.id === cardId),
          ),
          hand,
        },
      },
      () => randomizer.next(),
    );
    game.attachRandomCheckpoints(randomizer);
    game.play({ cardId: hand[0].id, cardIds: hand.map((block) => block.id) });
    const data = new Map<string, string>();
    const storage: SaveStorage = {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => void data.set(key, value),
      removeItem: (key) => void data.delete(key),
    };
    expect(saveRun(storage, game.snapshot(), "test.alchemy-run")).toBe(true);
    const loaded = loadRun(storage, deck, dealerRegistry, "test.alchemy-run");
    expect(loaded).not.toBeNull();
    const restored = GameRun.fromSnapshot(dealerRegistry, rules, deck, loaded!, () => 0);
    expect(restored.state.field.map(({ block }) => materialOf(block))).toEqual([
      id("steam"),
      id("steam"),
    ]);
    expect(restored.actionFacts).toEqual([]);
  });
});
