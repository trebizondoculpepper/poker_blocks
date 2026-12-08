import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vite-plus/test";
import { standardDeck } from "../cards";
import { experimentalMaterials } from "../materials";
import { artworkBox, cardFaceArt } from "./face-art";

describe("shared face artwork", () => {
  it("a concealed card face (the Present, #568) prints nothing but keeps the card's seed", () => {
    const identity = standardDeck[0]!.traits.identity!;
    const fillText = vi.fn();
    const art = cardFaceArt(identity, { face: "concealed" });
    art.paint({ fillText } as unknown as CanvasRenderingContext2D, (tone) => tone);
    expect(fillText).not.toHaveBeenCalled();
    expect(art.seed).toBe(cardFaceArt(identity).seed);
    expect(experimentalMaterials.find(({ id }) => id === "giftWrap")!.cardFace).toBe("concealed");
  });

  it("preserves card seeds, fonts and ink, with rank and suit top-left, across the deck", () => {
    for (const {
      traits: { identity: maybe },
    } of standardDeck) {
      const identity = maybe!;
      const calls: unknown[] = [];
      const g = {
        fillText: vi.fn((text, x, y) => calls.push([text, x, y, g.font, g.fillStyle])),
        font: "",
        fillStyle: "",
        textAlign: "",
        textBaseline: "",
      };
      const art = cardFaceArt(identity);
      art.paint(g as unknown as CanvasRenderingContext2D, (tone) => tone);
      expect(art.seed).toBe(`${identity.rank}-${identity.suit.name}`);
      expect(calls).toEqual([
        [
          identity.rank,
          256 * 0.08 + (256 * 0.36) / 2,
          256 * 0.08,
          "bold 77px system-ui, sans-serif",
          identity.suit.color === "#bd3651" ? "red" : "black",
        ],
        [
          identity.suit.symbol,
          256 * 0.08 + (256 * 0.36) / 2,
          256 * (0.08 + 0.3),
          "92px Georgia, serif",
          identity.suit.color === "#bd3651" ? "red" : "black",
        ],
      ]);
      expect(g.textAlign).toBe("center");
      expect(g.textBaseline).toBe("top");
    }
  });
  it("keeps the material builder independent of card identity and face-art kinds", () => {
    const source = readFileSync(new URL("./block-appearance.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/IdentityTrait|\.rank\b|\.suit\b|cardFaceArt|letterFaceArt/);
  });

  describe("rank and suit with the material's artwork (#1534, #1565)", () => {
    const identity = standardDeck[0]!.traits.identity!;
    const canvas = () => {
      const calls: unknown[][] = [];
      const g = {
        font: "",
        fillStyle: "",
        textAlign: "",
        textBaseline: "",
        fillText: vi.fn((text: string, x: number, y: number) => calls.push(["text", text, x, y])),
        measureText: (text: string) => ({ width: text.length * 10 }),
        save: () => calls.push(["save"]),
        restore: () => calls.push(["restore"]),
        translate: (x: number, y: number) => calls.push(["translate", x, y]),
        scale: (x: number, y: number) => calls.push(["scale", x, y]),
      };
      return { g: g as unknown as CanvasRenderingContext2D, calls };
    };

    it("paints the artwork scaled into its box, then rank and suit as rankAndSuit does", () => {
      const { g, calls } = canvas();
      const artwork = vi.fn();
      cardFaceArt(identity, { face: "rankSuitAndArtwork", artwork, caption: "Water" }).paint(
        g,
        (tone) => tone,
      );
      expect(artwork).toHaveBeenCalledOnce();
      expect(calls.slice(0, 3)).toEqual([
        ["save"],
        ["translate", 256 * artworkBox.left, 256 * artworkBox.top],
        ["scale", artworkBox.size, artworkBox.size],
      ]);
      const texts = calls.filter(([kind]) => kind === "text").map(([, text]) => text);
      expect(texts).toEqual([identity.rank, identity.suit.symbol]);
    });

    it("shows the material's name in the box when it has no artwork, on up to two lines", () => {
      const { g, calls } = canvas();
      cardFaceArt(identity, { face: "rankSuitAndArtwork", caption: "atomic bomb" }).paint(
        g,
        (tone) => tone,
      );
      const texts = calls.filter(([kind]) => kind === "text");
      expect(texts.map(([, text]) => text)).toEqual([
        "atomic",
        "bomb",
        identity.rank,
        identity.suit.symbol,
      ]);
      const centreX = 256 * (artworkBox.left + artworkBox.size / 2);
      expect(texts[0][2]).toBe(centreX);
    });

    it("leaves faces that show no artwork unchanged", () => {
      const plain = canvas();
      const given = canvas();
      cardFaceArt(identity).paint(plain.g, (tone) => tone);
      cardFaceArt(identity, { artwork: vi.fn(), caption: "Water" }).paint(given.g, (tone) => tone);
      expect(given.calls).toEqual(plain.calls);
    });
  });
});
