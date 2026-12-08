/**
 * Dev Zero's selection (#1562; doc/alchemy-poker.md, "Dev Zero: single-block material audition"):
 * three independent choices, material, rank and suit, and the card they make. Pure, so the room
 * is tested without a renderer: changing one choice keeps the other two.
 */
import { rematerial } from "../../card-material";
import { standardDeck, type CardBlock } from "../../cards";
import type { BlockMaterial } from "../../materials";

export type AuditionOption = { readonly value: string; readonly label: string };
export type AuditionSelection = {
  readonly material: string;
  readonly rank: string;
  readonly suit: string;
};

/** Every supported rank and suit, in deck order, from the standard deck. */
export function rankAndSuitOptions(): { ranks: AuditionOption[]; suits: AuditionOption[] } {
  const ranks = new Map<string, AuditionOption>();
  const suits = new Map<string, AuditionOption>();
  for (const { traits } of standardDeck) {
    const { rank, suit } = traits.identity!;
    ranks.set(rank, { value: rank, label: rank });
    suits.set(suit.name, { value: suit.name, label: `${suit.symbol} ${suit.name}` });
  }
  return { ranks: [...ranks.values()], suits: [...suits.values()] };
}

/** The first of each list: the room's starting selection. */
export function initialSelection(
  materials: readonly AuditionOption[],
  ranks: readonly AuditionOption[],
  suits: readonly AuditionOption[],
): AuditionSelection {
  return { material: materials[0]!.value, rank: ranks[0]!.value, suit: suits[0]!.value };
}

/** One choice changed; the other two are kept. */
export function choose(
  selection: AuditionSelection,
  choice: keyof AuditionSelection,
  value: string,
): AuditionSelection {
  return { ...selection, [choice]: value };
}

/** The standard deck's card of this rank and suit, made of the chosen material. */
export function auditionCard({ material, rank, suit }: AuditionSelection): CardBlock {
  const card = standardDeck.find(
    ({ traits }) => traits.identity!.rank === rank && traits.identity!.suit.name === suit,
  );
  if (!card) throw new Error(`No ${rank} of ${suit} in the standard deck`);
  return rematerial(card, material as BlockMaterial);
}
