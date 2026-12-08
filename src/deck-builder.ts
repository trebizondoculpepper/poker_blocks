/**
 * Composable starting-deck builders (#827; doc/deck-builders.md). A deck-builder definition is an
 * ordered list of configured operations; the runner dispatches each by name through
 * `deckBuilderOperations`, never by mode, material or builder identity. Each operation takes the
 * context (the cards built so far and the builder's own seeded stream) and returns the next.
 * Operations create cards only: they move no live run card, change no shared deck, install no
 * listener and make no sound. Anything invalid throws `DeckBuilderError` and no deck is
 * published.
 *
 * All randomness comes from one stream seeded once per build, consumed in operation order, so a
 * seed and configuration rebuild the same deck. Balanced assignment keeps `makeDevDeck`'s exact
 * semantics (cyclic, then a seeded shuffle of assignments); it is not weighted sampling.
 */
import { createCard, standardDeck, type CardBlock, pokerIdentity } from "./cards";
import { rematerial } from "./card-material";
import { Registry } from "./core/registry";
import { shuffleCards } from "./deal";
import {
  getMaterialDefinition,
  materialPools,
  seededRandom,
  type BlockMaterial,
  type MaterialDefinition,
} from "./materials";
import { drawWeighted } from "./offer-weights";

export type DeckBuilderContext = { cards: readonly CardBlock[]; random: () => number };
export type DeckBuilderOperation = (
  context: DeckBuilderContext,
  config: unknown,
) => DeckBuilderContext;
export type DeckBuilderStep = { operation: string; config?: unknown };

export const deckBuilderOperations = new Registry<DeckBuilderOperation>("deck builder operation");

export class DeckBuilderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeckBuilderError";
  }
}

/** Build a deck: every operation in order, from an empty list and a stream seeded with `seed`. */
export function buildDeck(
  steps: readonly DeckBuilderStep[],
  seed: number,
  /** An optional card budget, checked after every operation so construction stops at once. */
  maxCards = Infinity,
): readonly CardBlock[] {
  const unknown = steps.filter(({ operation }) => !deckBuilderOperations.has(operation));
  if (unknown.length)
    throw new DeckBuilderError(
      `unknown deck builder operation(s): ${unknown.map((s) => s.operation).join(", ")}`,
    );
  const built = steps.reduce(
    (context, { operation, config }) => {
      const next = deckBuilderOperations.get(operation)(context, config);
      if (next.cards.length > maxCards)
        throw new DeckBuilderError(`the deck exceeds its ${maxCards}-card budget at ${operation}`);
      return next;
    },
    { cards: [] as readonly CardBlock[], random: seededRandom(seed) },
  ).cards;
  if (new Set(built.map(({ id }) => id)).size !== built.length)
    throw new DeckBuilderError("the built deck has duplicate card IDs");
  return built;
}

const requireCards = (context: DeckBuilderContext, operation: string) => {
  if (!context.cards.length) throw new DeckBuilderError(`${operation} needs cards to work on`);
};

/** A card made of `definition`, with any earlier material's traits removed first (#848 review). */
const assign = (card: CardBlock, definition: MaterialDefinition): CardBlock =>
  rematerial(card, definition.id as BlockMaterial);

const definitionOf = (material: unknown): MaterialDefinition => {
  if (typeof material !== "string") throw new DeckBuilderError("a material reference is required");
  return getMaterialDefinition(material as BlockMaterial);
};

/** A fresh card from a standard template: its own ID, or the first free numbered copy of it. */
const freshTemplate = ({ id, traits }: CardBlock, taken: Set<string>): CardBlock => {
  let next = id;
  for (let copy = 2; taken.has(next); copy++) next = `${id}#${copy}`;
  taken.add(next);
  return createCard(pokerIdentity({ id: next, traits }, "a standard template"), next);
};

// The 52 standard rank/suit templates, appended in their usual order as fresh instances. The
// first copy of each keeps its standard ID (saved runs resolve cards by it); a later copy of the
// same template gets a numbered one, so duplicate content never means a duplicate ID.
deckBuilderOperations.register("standardTemplates", (context) => {
  const taken = new Set(context.cards.map(({ id }) => id));
  const fresh = standardDeck.map((template) => freshTemplate(template, taken));
  return { ...context, cards: [...context.cards, ...fresh] };
});

// One fresh card for each material of a named pool, in pool order (#1563; doc/deck-builders.md):
// each takes the next standard rank and suit template, cycling through the 52, with a numbered ID
// for a later copy as `standardTemplates` numbers one. Which rank and suit a material gets is an
// assumption of the preview that uses it, not a game rule.
deckBuilderOperations.register("onePerMaterial", (context, raw) => {
  const { pool } = (raw ?? {}) as { pool?: unknown };
  if (typeof pool !== "string" || !materialPools.has(pool))
    throw new DeckBuilderError(
      `onePerMaterial needs a registered material pool, not ${String(pool)}`,
    );
  const materials = materialPools.get(pool)();
  if (!materials.length) throw new DeckBuilderError(`material pool "${pool}" is empty`);
  const taken = new Set(context.cards.map(({ id }) => id));
  const fresh = materials.map((definition, index) =>
    assign(freshTemplate(standardDeck[index % standardDeck.length], taken), definition),
  );
  return { ...context, cards: [...context.cards, ...fresh] };
});

// Every card made of one configured material.
deckBuilderOperations.register("assignUniform", (context, raw) => {
  requireCards(context, "assignUniform");
  const definition = definitionOf((raw as { material?: unknown } | undefined)?.material);
  return { ...context, cards: context.cards.map((card) => assign(card, definition)) };
});

// Chosen cards given chosen materials (#1177): a fixture's exact layout, by build index.
deckBuilderOperations.register("assignAt", (context, raw) => {
  requireCards(context, "assignAt");
  const { assignments = [] } = (raw ?? {}) as {
    assignments?: readonly { index: number; material: string }[];
  };
  const byIndex = new Map(
    assignments.map(({ index, material }) => [index, definitionOf(material)]),
  );
  if ([...byIndex.keys()].some((index) => !Number.isInteger(index) || !context.cards[index]))
    throw new DeckBuilderError("assignAt: every index must name a card already built");
  return {
    ...context,
    cards: context.cards.map((card, index) => {
      const definition = byIndex.get(index);
      return definition ? assign(card, definition) : card;
    }),
  };
});

// A pool's materials dealt cyclically across the cards, then the assignments shuffled with the
// builder's stream: exactly `makeDevDeck`'s semantics and random consumption.
deckBuilderOperations.register("assignBalanced", (context, raw) => {
  requireCards(context, "assignBalanced");
  const { pool = "gameplay" } = (raw ?? {}) as { pool?: string };
  const materials = materialPools.get(pool)();
  if (!materials.length) throw new DeckBuilderError(`material pool "${pool}" is empty`);
  const assignments = context.cards.map((_, index) => materials[index % materials.length]!);
  for (let index = assignments.length - 1; index > 0; index--) {
    const other = Math.floor(context.random() * (index + 1));
    [assignments[index], assignments[other]] = [assignments[other]!, assignments[index]!];
  }
  return {
    ...context,
    cards: context.cards.map((card, index) => assign(card, assignments[index]!)),
  };
});

// Each card's material sampled independently by weight (probabilities, not exact counts).
deckBuilderOperations.register("assignWeighted", (context, raw) => {
  requireCards(context, "assignWeighted");
  const { weights = [] } = (raw ?? {}) as {
    weights?: readonly { material: string; weight: number }[];
  };
  if (weights.some(({ weight }) => !Number.isFinite(weight) || weight < 0))
    throw new DeckBuilderError("material weights must be finite and nonnegative");
  const total = weights.reduce((sum, { weight }) => sum + weight, 0);
  if (!(total > 0) || !Number.isFinite(total))
    throw new DeckBuilderError("material weights must have a positive, finite sum");
  const candidates = weights.map(({ material, weight }) => ({
    definition: definitionOf(material),
    weight,
  }));
  return {
    ...context,
    cards: context.cards.map((card) =>
      assign(card, drawWeighted(candidates, ({ weight }) => weight, context.random)!.definition),
    ),
  };
});

// The built list permuted with the builder's stream: the same instances, a new order.
deckBuilderOperations.register("shuffle", (context) => ({
  ...context,
  cards: shuffleCards(context.cards, context.random),
}));

/** The normalised distribution a weighted step will sample from, for export alongside a run. */
export function normalisedWeights(weights: readonly { material: string; weight: number }[]) {
  const total = weights.reduce((sum, { weight }) => sum + weight, 0);
  return weights.map(({ material, weight }) => ({ material, share: weight / total }));
}
