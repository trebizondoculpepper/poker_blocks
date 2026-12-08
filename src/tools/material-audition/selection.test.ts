import { describe, expect, it } from "vite-plus/test";
import { standardDeck } from "../../cards";
import { materialOf } from "../../materials";
import { prepareAlchemyMaterials } from "../../alchemy/mode-materials";
import { alchemyPlayfieldId } from "../../alchemy/playfield-materials";
import { cardLook } from "../../card-look";
import { blockFaceArt } from "../../block-presentation";
import { auditionMaterials } from "./room";
import { auditionCard, choose, initialSelection, rankAndSuitOptions } from "./selection";

/** Dev Zero's selection (#1562), on the committed fixture catalogue. */
const prepared = prepareAlchemyMaterials(
  {
    catalogue: "fixture",
    cutoff: 6,
    playfield: {
      mass: { effective: 1, rationale: "test" },
      acoustics: { character: "plain", hardness: 3, attach: "material.attach.wood" },
      transitionSound: "material.attach.wood",
      appearanceOf: "paper",
    },
  },
  async () => ({ width: 32, height: 32 }) as unknown as CanvasImageSource,
);

describe("Dev Zero's material audition (#1562)", () => {
  it("offers every kept material, and every supported rank and suit", async () => {
    await prepared;
    const materials = await auditionMaterials("fixture", 6);
    expect(materials.map(({ label }) => label)).not.toContain("Ghost");
    expect(materials).toContainEqual({
      value: alchemyPlayfieldId("fixture", "water"),
      label: "Water",
    });
    const { ranks, suits } = rankAndSuitOptions();
    expect(ranks).toHaveLength(13);
    expect(suits).toHaveLength(4);
    // Every combination makes a card of that rank, suit and material.
    for (const { value: material } of materials)
      for (const { value: rank } of ranks)
        for (const { value: suit } of suits) {
          const card = auditionCard({ material, rank, suit });
          expect([card.traits.identity!.rank, card.traits.identity!.suit.name]).toEqual([
            rank,
            suit,
          ]);
          expect(materialOf(card)).toBe(material);
        }
    expect(standardDeck).toHaveLength(52);
  });

  it("keeps the other two choices when one changes", async () => {
    await prepared;
    const materials = await auditionMaterials("fixture", 6);
    const { ranks, suits } = rankAndSuitOptions();
    let selection = initialSelection(materials, ranks, suits);
    selection = choose(selection, "rank", "7");
    selection = choose(selection, "suit", "hearts");
    selection = choose(selection, "material", alchemyPlayfieldId("fixture", "steam"));
    expect(selection).toEqual({
      material: alchemyPlayfieldId("fixture", "steam"),
      rank: "7",
      suit: "hearts",
    });
    selection = choose(selection, "rank", "Q");
    expect(selection).toMatchObject({
      material: alchemyPlayfieldId("fixture", "steam"),
      suit: "hearts",
    });
  });

  it("draws a material without artwork with its name in the artwork box", async () => {
    await prepared;
    const card = auditionCard({
      material: alchemyPlayfieldId("fixture", "steam"),
      rank: "7",
      suit: "hearts",
    });
    const look = cardLook(card);
    const texts: string[] = [];
    const g = {
      font: "",
      fillStyle: "",
      textAlign: "",
      textBaseline: "",
      fillText: (text: string) => void texts.push(text),
      measureText: (text: string) => ({ width: text.length * 10 }),
      save() {},
      restore() {},
      translate() {},
      scale() {},
    } as unknown as CanvasRenderingContext2D;
    blockFaceArt(card, {
      face: look.cardFace,
      artwork: look.cardArtwork?.paint,
      caption: look.cardArtwork?.caption,
    }).paint(g, (tone) => tone);
    expect(texts[0]).toBe("Steam");
    expect(texts.slice(1)).toEqual(["7", "♥"]);
  });
});
