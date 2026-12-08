/**
 * Face artwork (#292, epic #291): what is printed on a block's faces, separate from the block's
 * geometry and material. The renderer (`block-appearance.ts`) never knows what the artwork is:
 * it asks the block's face art to paint itself, centred on a face, once for each layer it needs:
 *
 * - the **colour** print, in the material's ink;
 * - the **relief** stamp pressed into a material's height map (steel, wood, gold);
 * - the **skin** of see-through materials (fire, ice, crystal), drawn on front faces.
 *
 * Each layer passes a pen that turns an ink tone into a colour, so the art chooses a tone and the
 * material chooses the colour. The art's seed also seeds the material's noise (grain, cracks,
 * rivets), so a block looks the same every time it's drawn.
 */
import type { IdentityTrait } from "../cards";
import { Registry } from "../core/registry";
import { rankGlyph } from "./rank-faces";
import type { AcquiredBonusDescriptor } from "../modifier-registers";
import { paintAcquiredBonus } from "./acquired-bonus-label";

/** The ink tones artwork can ask for; each material's appearance gives each one a colour. */
export type InkTone = "red" | "black";

/** Turns an ink tone into the colour (or shade) the current layer paints with. */
export type FacePen = (tone: InkTone) => string;

export type FaceArt = {
  /** A stable string that seeds the material's noise for this block. */
  readonly seed: string;
  /** Paint the artwork centred on a 256px face canvas, in colours from the pen. */
  paint(g: CanvasRenderingContext2D, pen: FacePen): void;
};

export type CardFaceOptions = {
  /**
   * A rank glyph style (#489): each rank prints its own glyph for it where it has one
   * (`underlined` marks 6 and 9), its plain glyph otherwise. Omitted: the plain glyphs.
   */
  rankStyle?: string;
  /**
   * A registered card face (`cardFaces`): how the card shows its identity. A material chooses
   * it (`MaterialDefinition.cardFace`). Omitted: `rankAndSuit`.
   */
  face?: string;
  /**
   * The card's acquired bonus (#432), from `acquiredBonusDescriptor`: printed bottom-right over
   * whatever the card face paints, in its suit's tone. Omitted or null: no label.
   */
  bonus?: AcquiredBonusDescriptor | null;
  /**
   * The material's own artwork (#1565; doc/alchemy-poker.md, "Prototype playfield materials and
   * card faces"), from its definition's `cardArtwork`: painted by a card face that shows
   * artwork. Faces that don't show artwork ignore it.
   */
  artwork?: FaceArt["paint"];
  /** The material's display name, shown in place of absent artwork by a face that shows artwork. */
  caption?: string;
};

/** Paints a card's identity on a face; registered by name in `cardFaces`. */
export type CardFace = (identity: IdentityTrait, options: CardFaceOptions) => FaceArt["paint"];

/**
 * How a card can show its identity (#568). `rankAndSuit` prints both; `concealed` prints
 * nothing, so the card's identity stays a surprise (the Present, #492). The card's seed is the
 * same either way, so its material's noise doesn't change.
 */
export const cardFaces = new Registry<CardFace>("card face");

/**
 * Where rank and suit sit (doc/presentation-contracts.md, "Acquired bonus artwork and inspection"):
 * top-left, at the same inset as the acquired-bonus label, which takes the bottom-right.
 */
export const rankAndSuitLayout = { inset: 0.08, rank: 0.3, suit: 0.36 };

/** A card's rank above its suit, top-left, in its suit's tone. */
cardFaces.register("rankAndSuit", (identity, options) => {
  const rank = rankGlyph(identity.rank, options.rankStyle);
  const tone: InkTone = identity.suit.tone;
  return (g, pen) => {
    const size = 256;
    const { inset, rank: rankHeight, suit: suitHeight } = rankAndSuitLayout;
    // Centred on one column, so a wide rank (10) and its suit stay aligned.
    const column = size * inset + (size * suitHeight) / 2;
    g.fillStyle = pen(tone);
    g.textAlign = "center";
    g.textBaseline = "top";
    g.font = `bold ${Math.round(size * rankHeight)}px system-ui, sans-serif`;
    g.fillText(rank, column, size * inset);
    g.font = `${Math.round(size * suitHeight)}px Georgia, serif`;
    g.fillText(identity.suit.symbol, column, size * (inset + rankHeight));
  };
});
cardFaces.register("concealed", () => () => {});

/**
 * Where a material's artwork sits (#1565): the face's upper right, clear of the rank and suit
 * column (which ends at `inset + suit` = 0.44) and of the acquired-bonus label bottom-right.
 * Fractions of the face: left, top and side.
 */
export const artworkBox = { left: 0.46, top: 0.08, size: 0.46 };

/** The caption's largest and smallest type, as fractions of the face. */
const captionType = { largest: 0.12, smallest: 0.05 };

/** Breaks a caption into at most two lines at the space nearest its middle. */
function captionLines(caption: string): string[] {
  const spaces = [...caption.matchAll(/ /g)].map(({ index }) => index);
  const middle = caption.length / 2;
  const split = spaces.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
  return split === undefined ? [caption] : [caption.slice(0, split), caption.slice(split + 1)];
}

/** Paints the caption centred in the artwork box, scaled down until every line fits. */
function paintCaption(g: CanvasRenderingContext2D, pen: FacePen, caption: string, tone: InkTone) {
  const size = 256;
  const box = artworkBox.size * size;
  const lines = captionLines(caption);
  let type = captionType.largest * size;
  const fits = () => {
    g.font = `bold ${Math.round(type)}px system-ui, sans-serif`;
    return lines.every((line) => g.measureText(line).width <= box);
  };
  while (!fits() && type > captionType.smallest * size) type -= 1;
  g.fillStyle = pen(tone);
  g.textAlign = "center";
  g.textBaseline = "middle";
  const centreX = (artworkBox.left + artworkBox.size / 2) * size;
  const centreY = (artworkBox.top + artworkBox.size / 2) * size;
  lines.forEach((line, index) =>
    g.fillText(line, centreX, centreY + (index - (lines.length - 1) / 2) * type * 1.1),
  );
}

/**
 * Rank and suit as `rankAndSuit` prints them, with the material's artwork fitted into the
 * artwork box, or its name there when it has no artwork (#1565).
 */
cardFaces.register("rankSuitAndArtwork", (identity, options) => {
  const rankAndSuit = cardFaces.get("rankAndSuit")(identity, options);
  const { artwork, caption = "" } = options;
  return (g, pen) => {
    const size = 256;
    if (artwork) {
      g.save();
      g.translate(artworkBox.left * size, artworkBox.top * size);
      g.scale(artworkBox.size, artworkBox.size);
      artwork(g, pen);
      g.restore();
    } else paintCaption(g, pen, caption, identity.suit.tone);
    rankAndSuit(g, pen);
  };
});

/** A card's face art, painted by its card face (rank above suit unless the options say otherwise). */
export function cardFaceArt(identity: IdentityTrait, options: CardFaceOptions = {}): FaceArt {
  const paint = cardFaces.get(options.face ?? "rankAndSuit")(identity, options);
  const bonus = options.bonus;
  return {
    seed: `${identity.rank}-${identity.suit.name}`,
    paint: bonus
      ? (g, pen) => {
          paint(g, pen);
          paintAcquiredBonus(g, pen, identity.suit.tone, bonus);
        }
      : paint,
  };
}
