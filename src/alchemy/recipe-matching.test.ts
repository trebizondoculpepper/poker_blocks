import { describe, expect, it } from "vite-plus/test";
import { standardDeck, pokerIdentity, type CardBlock } from "../cards";
import { rematerial } from "../card-material";
// Register the material-scoped states (countdown, doneness) as the game does.
import "../cooking";
import "../trigger-countdown";
import type { PlacedBlock } from "../game-state";
import { materialOf, type BlockMaterial } from "../materials";
import { scoreFieldWithPassives } from "../passive-effects";
import { fixedRandom } from "../random";
import { chooseRecipes, transformedField, type MaterialRecipe } from "./recipe-matching";

/**
 * Alchemy Poker's first test slice (#1507; doc/alchemy-poker.md, "Scoring and recipes" and
 * "First test slice"): fixture cards built from the existing Poker Blocks materials, scored by the
 * existing scorer, with a small test recipe table over those real materials.
 */
const recipes: readonly MaterialRecipe[] = [
  { id: "earth+fire", ingredients: ["earth", "fire"], product: "terracotta" },
  { id: "fire+water", ingredients: ["fire", "water"], product: "cloud" },
  { id: "earth+water", ingredients: ["earth", "water"], product: "magic" },
  { id: "wood+wood", ingredients: ["wood", "wood"], product: "steel" },
];

const card = (label: string, material: BlockMaterial): CardBlock => {
  const [rank, suit] = [
    label.slice(0, -1),
    { h: "hearts", c: "clubs", d: "diamonds", s: "spades" }[label.at(-1)!],
  ];
  const base = standardDeck.find(
    (block) => block.traits.identity!.rank === rank && block.traits.identity!.suit.name === suit,
  )!;
  // Composed as a real card of that material, its material traits included.
  return rematerial(base, material);
};
const row = (...blocks: CardBlock[]): PlacedBlock[] =>
  blocks.map((block, x) => ({ block, cell: { x, y: 0, z: 0 } }));
const scored = (field: readonly PlacedBlock[]) =>
  scoreFieldWithPassives(field, []).map(({ line, contributingIds, points }) => ({
    blocks: line.blocks,
    contributingIds,
    points,
  }));
const choose = (field: readonly PlacedBlock[], random = fixedRandom(1)) =>
  chooseRecipes(scored(field), recipes, random);
const pairs = (field: readonly PlacedBlock[], random?: () => number) =>
  choose(field, random).map(({ blockIds, product }) => {
    const name = (id: string) => field.find(({ block }) => block.id === id)!.block.traits.identity!;
    return `${blockIds.map((id) => `${name(id).rank}${name(id).suit.name[0]}`).join("+")}=${product}`;
  });

describe("Alchemy Poker contributors and recipe matching (#1507)", () => {
  it("a high card cannot transform", () => {
    expect(choose(row(card("2h", "fire"), card("9c", "water")))).toEqual([]);
  });

  it("a matching adjacent scoring pair transforms both blocks", () => {
    const field = row(card("7h", "fire"), card("7c", "water"));
    expect(choose(field)).toEqual([
      {
        row: 0,
        recipe: "fire+water",
        blockIds: [field[0].block.id, field[1].block.id],
        ingredients: ["fire", "water"],
        product: "cloud",
      },
    ]);
    expect(transformedField(field, choose(field)).map(({ block }) => materialOf(block))).toEqual([
      "cloud",
      "cloud",
    ]);
  });

  it("three of a kind runs at most one recipe and leaves one contributor unchanged", () => {
    const field = row(card("7h", "fire"), card("7c", "water"), card("7d", "fire"));
    const [choice] = choose(field);
    expect(choose(field)).toHaveLength(1);
    const after = transformedField(field, [choice]).map(({ block }) => materialOf(block));
    expect(after.filter((material) => material === "cloud")).toHaveLength(2);
    expect(after.filter((material) => material === "fire")).toHaveLength(1);
  });

  it("two pair combines adjacent contributors across its poker groups; a kicker cannot join", () => {
    // 7♥ ice, 7♣ fire | 9♥ water, 9♣ ice | K♠ water: only 7♣–9♥ has a recipe among contributors.
    const field = row(
      card("7h", "ice"),
      card("7c", "fire"),
      card("9h", "water"),
      card("9c", "ice"),
      card("Ks", "water"),
    );
    expect(scoreFieldWithPassives(field, [])[0]!.hand).toBe("two-pair");
    expect(pairs(field)).toEqual(["7c+9h=cloud"]);
  });

  it("a kicker next to a scoring card never joins, even with a matching recipe", () => {
    const field = row(card("7h", "fire"), card("7c", "earth"), card("Kh", "water"));
    expect(pairs(field)).toEqual(["7h+7c=terracotta"]);
  });

  it("a full house combines contributors across its three and its pair", () => {
    const field = row(
      card("7h", "ice"),
      card("7c", "ice"),
      card("7d", "fire"),
      card("9h", "water"),
      card("9c", "ice"),
    );
    expect(scoreFieldWithPassives(field, [])[0]!.hand).toBe("full-house");
    expect(pairs(field)).toEqual(["7d+9h=cloud"]);
  });

  it("four scoring blocks use the two outside recipes over the single middle one", () => {
    const field = row(
      card("7h", "fire"),
      card("7c", "water"),
      card("7d", "fire"),
      card("7s", "water"),
    );
    expect(pairs(field)).toEqual(["7h+7c=cloud", "7d+7s=cloud"]);
  });

  it("chooses randomly among equally large sets, reproducibly from the seed", () => {
    // fire–water and water–fire overlap on the middle seven: two sets of one.
    const field = row(card("7h", "fire"), card("7c", "water"), card("7d", "fire"));
    expect(pairs(field, fixedRandom(7))).toEqual(pairs(field, fixedRandom(7)));
    expect(pairs(field, () => 0)).toEqual(["7h+7c=cloud"]);
    expect(pairs(field, () => 0.99)).toEqual(["7c+7d=cloud"]);
    // No random draw is needed when only one maximum set exists.
    let draws = 0;
    choose(row(card("7h", "fire"), card("7c", "water")), () => (draws++, 0));
    expect(draws).toBe(0);
  });

  it("keeps every block's rank, suit and cell; unmatched blocks keep their material", () => {
    const field = row(card("7h", "fire"), card("7c", "earth"), card("Kh", "water"));
    const after = transformedField(field, choose(field));
    expect(after.map(({ cell }) => cell)).toEqual(field.map(({ cell }) => cell));
    expect(after.map(({ block }) => pokerIdentity(block))).toEqual(
      field.map(({ block }) => pokerIdentity(block)),
    );
    expect(after.map(({ block }) => block.id)).toEqual(field.map(({ block }) => block.id));
    expect(after.map(({ block }) => materialOf(block))).toEqual([
      "terracotta",
      "terracotta",
      "water",
    ]);
  });

  it("scores with the pre-transformation materials; the same material adds nothing on a kicker", () => {
    // Wood adds a point to a card only when it contributes (doc/game.md worked examples).
    const field = row(card("7h", "wood"), card("7c", "wood"), card("3s", "wood"));
    const paperKicker = row(card("7h", "wood"), card("7c", "wood"), card("3s", "paper"));
    expect(scored(field)[0]!.points).toBe(32);
    expect(scored(paperKicker)[0]!.points).toBe(32);
    expect(pairs(field)).toEqual(["7h+7c=steel"]);
    const after = transformedField(field, choose(field));
    expect(after.map(({ block }) => materialOf(block))).toEqual(["steel", "steel", "wood"]);
    // The score was finalized from wood: steel's multiplier would have made it 35.
    expect(scored(row(card("7h", "steel"), card("7c", "paper")))[0]!.points).toBe(35);
  });

  it("the higher-scoring row has first use of a shared block; the lower row uses what remains", () => {
    // Across (y = 0): 9♥ fire, 9♣ water, 4♠ fire, 4♥ water — two pair.
    // Down (x = 1):   9♣ water, 9♦ earth, 9♠ ice — three of a kind through the shared 9♣.
    const nine = card("9c", "water");
    const field: PlacedBlock[] = [
      { block: card("9h", "fire"), cell: { x: 0, y: 0, z: 0 } },
      { block: nine, cell: { x: 1, y: 0, z: 0 } },
      { block: card("4s", "fire"), cell: { x: 2, y: 0, z: 0 } },
      { block: card("4h", "water"), cell: { x: 3, y: 0, z: 0 } },
      { block: card("9d", "earth"), cell: { x: 1, y: 1, z: 0 } },
      { block: card("9s", "ice"), cell: { x: 1, y: 2, z: 0 } },
    ];
    const rows = scored(field);
    expect(rows).toHaveLength(2);
    expect(rows[1]!.points).toBeGreaterThan(rows[0]!.points);
    const choices = chooseRecipes(rows, recipes, fixedRandom(1));
    expect(choices.map(({ row: index }) => index)).toEqual([1, 0]);
    expect(pairs(field)).toEqual(["9c+9d=magic", "4s+4h=cloud"]);
    const uses = choices.flatMap(({ blockIds }) => blockIds).filter((id) => id === nine.id);
    expect(uses).toHaveLength(1);
  });

  it("recomposes a transformed block's material traits", () => {
    const field = row(card("7h", "wood"), card("7c", "wood"));
    expect(field[0].block.traits).not.toHaveProperty("resistant");
    const after = transformedField(field, choose(field));
    expect(after.map(({ block }) => materialOf(block))).toEqual(["steel", "steel"]);
    for (const { block } of after) expect(block.traits).toHaveProperty("resistant");
  });

  it("clears state scoped to the ingredient material", () => {
    const field = row(card("7h", "wood"), card("7c", "wood")).map((placed) => ({
      ...placed,
      block: {
        ...placed.block,
        traits: { ...placed.block.traits, countdown: { left: 2 }, doneness: { step: 1 } },
      } as CardBlock,
    }));
    for (const { block } of transformedField(field, choose(field))) {
      expect(block.traits).not.toHaveProperty("countdown");
      expect(block.traits).not.toHaveProperty("doneness");
    }
  });
});
