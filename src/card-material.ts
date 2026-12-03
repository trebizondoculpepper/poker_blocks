import type { GameEvent, ReactionState } from "./passives";
import type { SoundEffectId } from "./audio/sfx-registry";
import { stateBonuses } from "./state-bonuses";
import type { ScoringModifier } from "./scoring-modifier";
/**
 * Permanent per-card material change (#387, split from #384): the model command a
 * transmogrifier (and later a material reaction, #366) uses to give one card a new material
 * for the rest of the run. The card keeps its id, rank and suit; only its material, and the
 * traits its material brings, change.
 *
 * Saves store card ids and rebuild cards from the starting deck and the bought-card ledger, so a
 * changed material would be lost on Continue. The run therefore keeps a ledger of changed
 * materials, `GameState.cardStates`, which the save writes as an optional record and applies
 * after rebuilding the cards (src/save.ts). Older saves without it stay readable.
 */
import type { CardBlock } from "./cards";
import type { GameState } from "./game-state";
import { cardStateAppliers } from "./card-states";
import { Registry } from "./core/registry";
import { roundEndResets } from "./round-end";

/**
 * Card states that belong to a card's material (#372, doneness), by trait name: a material
 * change clears them from the card and its saved ledger. Each owning module registers its own.
 */
export const materialScopedStates = new Registry<true>("material-scoped card state");
import {
  getMaterialDefinition,
  materialOf,
  transitionSoundOf,
  withMaterial,
  type BlockMaterial,
} from "./materials";

/** What the run remembers about a card beyond its definition: its changed material. */
export type CardState = {
  material?: BlockMaterial;
  stateBonus?: string;
  doneness?: number;
  /** Plays left before its countdown triggers it (#434). */
  countdown?: number;
  /** Acquired scoring modifiers by lifetime register (#431). */
  modifiers?: Readonly<Record<string, ScoringModifier>>;
};

/**
 * The card with `material` in place of its current one: the traits its old material brought are
 * removed before the new material's are added, so nothing of the old material lingers (a
 * transparent card turned to wood is no longer transparent).
 */
export function rematerial(card: CardBlock, material: BlockMaterial): CardBlock {
  const old = getMaterialDefinition(materialOf(card));
  const traits = { ...card.traits } as Record<string, unknown>;
  for (const name of Object.keys(old.traits)) delete traits[name];
  return withMaterial(
    { ...card, traits: traits as CardBlock["traits"] },
    getMaterialDefinition(material),
  );
}

/**
 * The card after a permanent change to `material`: state scoped to its old material (doneness,
 * countdown) is dropped, then the material is recomposed with `rematerial`.
 */
export function changedMaterial(card: CardBlock, material: BlockMaterial): CardBlock {
  const traits = { ...card.traits } as Record<string, unknown>;
  for (const name of materialScopedStates.names()) delete traits[name];
  return rematerial({ ...card, traits: traits as CardBlock["traits"] }, material);
}

/**
 * Change one card's material wherever it is (hand, field, deck, discard pile; the bought-card
 * ledger too), and record it so a save keeps it. Null when no card has that id, or when it is
 * already made of `material`: such a change is refused rather than spending anything.
 */
export function changeCardMaterial(
  state: GameState,
  cardId: string,
  material: BlockMaterial,
): GameState | null {
  const current = [
    ...state.hand,
    ...state.field.map(({ block }) => block),
    ...state.deck,
    ...state.discardPile,
  ].find(({ id }) => id === cardId);
  if (!current || materialOf(current) === material) return null;
  // State that belongs to the old material (doneness, #372) goes with it: from the card and
  // from the saved ledger, so the inspector and later reactions agree.
  const scoped = materialScopedStates.names();
  const swap = (card: CardBlock) => (card.id === cardId ? changedMaterial(card, material) : card);
  const entry = { ...state.cardStates?.[cardId] } as Record<string, unknown>;
  for (const name of scoped) delete entry[name];
  return {
    ...state,
    hand: state.hand.map(swap),
    field: state.field.map((placed) => ({ ...placed, block: swap(placed.block) })),
    deck: state.deck.map(swap),
    discardPile: state.discardPile.map(swap),
    ...(state.boughtCards ? { boughtCards: state.boughtCards.map(swap) } : {}),
    cardStates: { ...state.cardStates, [cardId]: { ...(entry as CardState), material } },
  };
}

// A changed material is restored first (#387).
cardStateAppliers.register("material", {
  order: 0,
  apply: (card, value) => rematerial(card, value as BlockMaterial),
});

// Cards of a material with a `roundEndMaterial` become it when the round ends: gelato back to
// custard (#383). Read uniformly from each card's own material definition.
roundEndResets.register("roundEndMaterial", (state) =>
  [
    ...state.hand,
    ...state.field.map(({ block }) => block),
    ...state.deck,
    ...state.discardPile,
  ].reduce((current, card) => {
    const target = getMaterialDefinition(materialOf(card)).roundEndMaterial;
    return [target ?? []]
      .flat()
      .reduce(
        (next, kind) => changeCardMaterial(next, card.id, kind as BlockMaterial) ?? next,
        current,
      );
  }, state),
);

/** A card's resolved material and state, as a transition fact records it (#539). */
export function transitionStateOf(card: CardBlock): ReactionState {
  const stateBonus = [card.traits.stateBonus ?? []].flat()[0]?.id;
  // A cooking step by its name from the material's own steps ("Raw", "Seared", ...).
  const step = [card.traits.doneness ?? []]
    .flat()
    .map(({ step: index }) => getMaterialDefinition(materialOf(card)).cookable?.steps[index])[0];
  return {
    material: materialOf(card),
    ...(stateBonus ? { stateBonus } : {}),
    ...(step ? { doneness: step } : {}),
  };
}

/** A card anywhere the run holds it. */
export function findRunCard(state: GameState, cardId: string): CardBlock | undefined {
  return [
    ...state.hand,
    ...state.field.map(({ block }) => block),
    ...state.deck,
    ...state.discardPile,
  ].find(({ id }) => id === cardId);
}

/**
 * The committed transition fact's payload (doc/presentation-contracts.md, "Committed transition
 * fact"): the resolved before/after descriptors and the immutable before/after card snapshots,
 * captured at the authoritative mutation, so a delayed response never reads newer live state.
 * The pose is the presentation mount found by `blockId`.
 */
export function transitionCapture(before: CardBlock, after: CardBlock) {
  return {
    transition: { from: transitionStateOf(before), to: transitionStateOf(after) },
    snapshots: { before, after },
  };
}

/**
 * The sound of becoming a resolved state (#539): a target state that declares its own transition
 * sound (Hot or Boiling Water), else the target material's. One resolver for every cause.
 */
export function transitionSoundFor(state: ReactionState): SoundEffectId {
  const own = [state.stateBonus ?? []]
    .flat()
    .filter((id) => stateBonuses.has(id))
    .map((id) => stateBonuses.get(id).transitionSound)
    .find((sound) => sound !== undefined);
  return own ?? transitionSoundOf(state.material as BlockMaterial);
}

/**
 * The authoritative material change as a committed operation (#539): the new state and the
 * `block.materialChanged` fact it captured, or null (changing nothing) when refused or already
 * that material. Every cause that changes a card's material outside a reaction uses this.
 */
export function changeMaterialCommitted(
  state: GameState,
  cardId: string,
  material: BlockMaterial,
): { state: GameState; events: GameEvent[] } | null {
  const next = changeCardMaterial(state, cardId, material);
  const before = findRunCard(state, cardId);
  const after = next && findRunCard(next, cardId);
  if (!next || !before || !after) return null;
  const capture = transitionCapture(before, after);
  return {
    state: next,
    events: [
      {
        type: "block.materialChanged",
        blockId: cardId,
        ...capture,
        transitionSound: transitionSoundFor(capture.transition.to),
      },
    ],
  };
}
