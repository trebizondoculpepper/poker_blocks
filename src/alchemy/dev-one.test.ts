import { describe, expect, it } from "vite-plus/test";
import { standardDeck } from "../cards";
import { roundOutcome, dealerRegistry } from "../dealer";
import { buildDeck, DeckBuilderError } from "../deck-builder";
import { GameRun } from "../game-run";
import { gameModeFor } from "../game-modes";
import { materialOf, materialPools } from "../materials";
import { baseRunRules } from "../mode-trait-rules";
import { scoreFieldWithPassives } from "../passive-effects";
import { demoRunRules } from "../run-rules";
import { createRunSetupRegistry } from "../run-setup-behaviours";
import type { RunSetupServices, RunSetupStep } from "../run-setup";
import type { AlchemyMaterialsTrait } from "./mode-materials";
import { alchemyPlayfieldId } from "./playfield-materials";
import { alchemyMaterialPool } from "./recipe-source";

/**
 * Dev One, the shuffled-material playfield preview (#1563; doc/alchemy-poker.md, "Dev One"), on
 * the committed fixture catalogue: one card per installed material, shuffled from the run's seed,
 * dealt once, unscored, and never won or lost.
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
const pool = alchemyMaterialPool("fixture");
const decoded = { width: 32, height: 32 } as unknown as CanvasImageSource;
const prepared = import("./mode-materials").then(({ prepareAlchemyMaterials }) =>
  prepareAlchemyMaterials(trait, async () => decoded),
);

/** Dev One's run setup (game-modes.test.ts checks the mode's own), on the fixture source. */
const devOneSteps: readonly RunSetupStep[] = [
  { step: "sandbox" },
  { step: "devUnscored" },
  {
    step: "deckBuilder",
    operations: [{ operation: "onePerMaterial", config: { pool } }, { operation: "shuffle" }],
  },
];

const services = (seed: number): RunSetupServices => ({
  standardDeck,
  newSeed: () => seed,
  random: () => 0,
});

/** A new Dev One run, as the run controller deals one. */
const devOneRun = (seed: number) => {
  const registry = createRunSetupRegistry(() => undefined);
  const steps = devOneSteps;
  const rules = registry.policy(steps, demoRunRules, services(seed));
  const dealt = registry.deck(steps, { deck: standardDeck }, services(seed));
  return { rules, game: new GameRun(dealerRegistry, rules, dealt.deck, () => 0.5) };
};

const allCards = (game: GameRun) => [...game.state.deck, ...game.state.hand];

describe("onePerMaterial (#1563)", () => {
  it("makes one card per pool material, cycling the standard templates with fresh ids", async () => {
    await prepared;
    const materials = materialPools.get(pool)();
    expect(materials.length).toBeGreaterThan(1);
    const cards = buildDeck([{ operation: "onePerMaterial", config: { pool } }], 1);
    expect(cards.map(materialOf)).toEqual(materials.map(({ id }) => id));
    expect(cards[0].id).toBe(standardDeck[0].id);
    expect(new Set(cards.map(({ id }) => id)).size).toBe(cards.length);
    // Past the 52 templates the ranks and suits start again, with numbered ids.
    const twice = buildDeck(
      [{ operation: "standardTemplates" }, { operation: "onePerMaterial", config: { pool } }],
      1,
    );
    expect(twice[52].id).toBe(`${standardDeck[0].id}#2`);
    expect(twice[52].traits.identity).toEqual(standardDeck[0].traits.identity);
  });

  it("rejects an unknown or empty pool", async () => {
    await prepared;
    expect(() => buildDeck([{ operation: "onePerMaterial", config: { pool: "nope" } }], 1)).toThrow(
      DeckBuilderError,
    );
    materialPools.register("dev-one-empty", () => []);
    expect(() =>
      buildDeck([{ operation: "onePerMaterial", config: { pool: "dev-one-empty" } }], 1),
    ).toThrow(/empty/);
  });
});

describe("Dev One: shuffled-material playfield preview (#1563)", () => {
  it("registers the source's material pool once, in catalogue order", async () => {
    await prepared;
    const { prepareAlchemyMaterials } = await import("./mode-materials");
    const before = materialPools.get(pool)();
    await prepareAlchemyMaterials(trait, async () => decoded);
    expect(materialPools.get(pool)()).toBe(before);
    expect(before[0].id).toBe(alchemyPlayfieldId("fixture", "water"));
  });

  it("deals every installed material exactly once, in an order drawn from the run's seed", async () => {
    await prepared;
    const materials = materialPools
      .get(pool)()
      .map(({ id }) => id);
    const first = devOneRun(11).game;
    const dealt = allCards(first).map(materialOf);
    expect([...dealt].sort()).toEqual([...materials].sort());
    const orders = [11, 12, 13, 14].map((seed) =>
      allCards(devOneRun(seed).game).map(materialOf).join(","),
    );
    expect(new Set(orders).size).toBeGreaterThan(1);
  });

  it("scores nothing, and stays in play once every card is placed", async () => {
    await prepared;
    const { game } = devOneRun(11);
    let placed = 0;
    // Each card placed by hand east of the last, in one row along the playfield.
    while (game.state.hand.length) {
      const [card] = game.state.hand;
      const last = game.state.field.at(-1)?.block.id;
      expect(game.play({ cardId: card.id, targetId: last, face: "east" })).not.toBeNull();
      placed++;
      game.refillHand();
    }
    expect(placed).toBe(materialPools.get(pool)().length);
    expect(game.state.deck).toEqual([]);
    expect(game.state.round.score).toBe(0);
    expect(roundOutcome(game.state)).toBe("playing");
    // The same board would score under the ordinary scorer.
    const lines = scoreFieldWithPassives(
      game.state.field,
      game.state.passiveRack,
      undefined,
      () => 0.5,
    );
    expect(lines.reduce((sum, { points }) => sum + points, 0)).toBeGreaterThan(0);
    expect(game.state.field).toHaveLength(placed);
  });

  it("composes the materials without the recipe controller", () => {
    const mode = gameModeFor("dev1");
    expect(mode.traits.alchemyMaterials).toBeDefined();
    expect(mode.traits.alchemyRecipes).toBeUndefined();
    expect(baseRunRules(mode).playfield ?? []).not.toContainEqual(
      expect.objectContaining({ id: "alchemyRecipeController" }),
    );
    // The playable prototype composes both.
    expect(baseRunRules(gameModeFor("dev24")).playfield?.[0]).toMatchObject({
      id: "alchemyRecipeController",
    });
  });
});
