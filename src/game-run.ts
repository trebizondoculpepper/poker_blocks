import { describeCommand, type CommittedMetadata } from "./command-codecs";
import {
  appendStagePlay,
  legacyStageHistory,
  startStageHistory,
  type StageScoreHistory,
} from "./stage-score-history";
import type { DeckBuilderStep } from "./deck-builder";
import {
  attachPlayfield,
  playSteps,
  type PlayPhases,
  type PlayStepContext,
} from "./lifecycle/play-phases";
import { resetStageState } from "./stage-end";
import { resetRoundState } from "./round-end";
import { clearField, removeCardForRun } from "./card-ownership";
import { expireRetained, resetAtBoundary, retentionsEndingAfter } from "./retention";
// Registers the spawn-beyond-pair reaction result (#425).
import "./pair-spawn";
// The Present and its grant command (#651).
import "./present";
// Registers the opaque container's opening, run by the play's opening phase (#930).
import "./opaque-opening";
// Registers cooking's stage-end reset (#372).
import "./cooking";
// Registers the `trigger-block` rule command (#433).
import "./triggers";
// Registers the self-destruct and trigger-targets responses (#435).
import "./trigger-responses";
// The Alchemy recipe step and its controller (#1533), composed by a mode that wants them.
import "./alchemy/recipe-step";
import type { AppliedReaction } from "./reactions";
import { setCardStateBonus } from "./state-bonuses";
import { useRackItem } from "./rack-item-effects";
import type { BlockMaterial } from "./materials";
import { changeCardMaterial } from "./card-material";
import type { CardBlock } from "./cards";
import { resaleValue } from "./resale";
import { blockCanDestroy, blockDestroySound } from "./block-trait-behaviours";
import { Registry } from "./core/registry";
import { roundOutcome, type Dealer } from "./dealer";
import type { GameState, PlacedBlock, PlayAction } from "./game-state";
import type { DestroyCause } from "./traits/destructible";
import { moveItem } from "./zones";
import {
  ledgerTotal,
  materialHandRewardEntries,
  materialFieldRewardEntries,
  stageRewardLedger,
  rewardEffects,
  type RewardEntry,
  type StageReward,
} from "./stage-rewards";
import { emptyRunStats, recordPlay, recordRoundComplete, type RunStats } from "./run-stats";
import { stageKinds, stageOrdinal, type RunRules, type StageKind } from "./run-rules";
import {
  createPassiveBlock,
  PassiveEventQueue,
  passiveDefinitions,
  randomPassiveDefinitions,
  type GameEvent,
  type PassiveBlock,
  type StageContext,
} from "./passives";
import {
  crossingCells,
  beforeTotalPhase,
  numberActivations,
  resolvePassiveRules,
  withOperationCounter,
  scoreFieldWithPassives,
  type PassiveScoredLine,
  type RuleActivation,
} from "./passive-effects";
import {
  commitCommands,
  commitCommandsWithOutcomes,
  sourcedTarget,
  type CommandTarget,
} from "./rule-commands";
import type { RandomCursor } from "./random";
import {
  ActionContext,
  captured,
  ActionLedger,
  defaultResolutionLimits,
  type ActionLedgerState,
  type EventEnvelope,
} from "./lifecycle/action";

/** What a session's random stream offers for rolling an action's draws back (#657). */
export type RandomCheckpoints = {
  checkpoint(): { state: number; draws: number };
  restore(mark: { state: number; draws: number }): void;
};
import { offerKind, type OfferDestination, type OfferRun, type ShopOffer } from "./offer-kinds";

/** Where a run is: one of a round's three stages, the shop, or finished after a loss. */
export type RunPhase = StageKind | "shop" | "over";
/** A position outcome describes the run without naming any scene. */
export type RunPositionOutcome = `run.position.${RunPhase}`;
/**
 * Every outcome a mode's game flow places a scene for: the run's position, and a won stage
 * whose rewards have been paid (the stage-won presentation, #91).
 */
export type RunFlowOutcome = RunPositionOutcome | "run.stage.won";

/** A deeply frozen plain copy: published metadata can't be changed by any listener (#1243). */
function deepFrozen<T>(value: T): T {
  const copy = structuredClone(value);
  const freeze = (node: unknown) => {
    if (typeof node !== "object" || node === null || Object.isFrozen(node)) return;
    Object.values(node).forEach(freeze);
    Object.freeze(node);
  };
  freeze(copy);
  return copy;
}

/** Each stage starts its own score history at (0, 0) with its resolved allowance (#1063). */
const withStageHistory = (
  state: GameState,
  rules: { plays: number; targetScore: number },
  previous?: StageScoreHistory,
): GameState => ({
  ...state,
  round: { ...state.round, history: startStageHistory(rules, previous) },
});

/** What a future save/Continue flow needs to restore a run. */
export type RunSnapshot = {
  round: number;
  phase: RunPhase;
  /** Stage that opened this shop; absent in older saves, which only had boss shops. */
  shopAfter?: StageKind;
  dealer: string;
  state: GameState;
  /** Run totals for the game over screen; older saves have none (zeros). */
  stats?: RunStats;
  /** The last stage paid out (round:phase) and what it paid, so it never pays twice. */
  rewarded?: { stage: string; reward: StageReward };
  /** The seed a run setup step dealt this run's deck from, so Continue rebuilds the same deck. */
  seed?: number;
  /** The deck-builder recipe the deck was dealt from, if a `deckBuilder` step dealt it (#827). */
  deckRecipe?: readonly DeckBuilderStep[];
  /**
   * The session's random seed and how far its sequence had reached, so Continue resumes the
   * same sequence rather than replaying it (#134).
   */
  random?: RandomCursor;
  /** Which actions have resolved, so Continue still rejects a duplicate (#661 review). */
  actions?: ActionLedgerState;
};

/**
 * Controls one game attempt: each stage → shop → next stage (or round).
 * It keeps the current facts while a registered dealer, chosen per stage, applies the rules.
 */
/** How many run instances this page has made: each one's token is unique (#881). */
let runInstances = 0;

export class GameRun {
  private readonly dealers: Registry<Dealer>;
  private readonly config: RunRules;
  private random: () => number;
  private activeDealer: Dealer;
  private currentState: GameState;
  private currentRound = 1;
  private currentPhase: RunPhase = "stage-1";
  private shopAfter: StageKind | null = null;
  private runStats: RunStats = emptyRunStats;
  private readonly passiveEvents = new PassiveEventQueue();
  private scoredLines: PassiveScoredLine[] = [];
  /** The field as the last play scored it, before any after-score step changed it (#904). */
  private scoringField: GameState["field"] = [];
  /** The rules that fired during the last discard, in the order they resolved (#81). */
  private discardActivations: RuleActivation[] = [];
  private discardEvents: readonly GameEvent[] = [];
  private rewarded: { stage: string; reward: StageReward } | null = null;
  private randomCursor: RandomCursor | undefined;
  private runSeed: number | undefined;
  private deckRecipe: readonly DeckBuilderStep[] | undefined;
  /** The stage (round:phase) whose final stage.won or stage.lost has been emitted. */
  private decidedStage: string | null = null;
  /** Rewinds the session's random stream when an action rolls back (#657); none in tests. */
  private randomCheckpoints: RandomCheckpoints | null = null;
  /** Resolved action IDs, so a duplicate submission is rejected (#657). */
  private actions = new ActionLedger();
  /** Bumped by every committed action: the version a captured fact describes. */
  private version = 0;
  private lastFacts: readonly EventEnvelope[] = [];
  private readonly committedListeners = new Set<
    (facts: readonly EventEnvelope[], metadata: CommittedMetadata) => void
  >();
  /** The action resolving now, if any: every drain and command inside it shares its budget. */
  private activeAction: { context: ActionContext; phase: string; batchId: string | null } | null =
    null;
  private lastFailure: Error | null = null;

  constructor(
    dealers: Registry<Dealer>,
    config: RunRules,
    cards: readonly CardBlock[],
    random: () => number = Math.random,
  ) {
    this.dealers = dealers;
    this.config = config;
    // The playfield's controllers attach their steps as the run is composed, never mid-play.
    this.playPhases = attachPlayfield(config.playfield);
    this.random = random;
    const setup = config.stage(1, "stage-1");
    this.activeDealer = dealers.get(setup.dealer);
    // One stage start, so the opening deck is shuffled once and the hand is its top (#551).
    this.currentState = withStageHistory(this.activeDealer.startGame(cards, random, setup), setup);
    this.passiveEvents.syncRack(this.currentState.passiveRack);
    this.lifecycle("stage.started");
  }

  /** Resume a saved run exactly where it was. Validate the snapshot first (see save.ts). */
  static fromSnapshot(
    dealers: Registry<Dealer>,
    config: RunRules,
    cards: readonly CardBlock[],
    snapshot: RunSnapshot,
    random: () => number = Math.random,
  ): GameRun {
    // Hydrating replaces the dealt state wholesale, so the constructor's deal must not touch
    // the restored stream: drawing a hand that is thrown away would move the resume several steps
    // on and make Continue differ from uninterrupted play (#134). `random` is attached after.
    const session = new GameRun(dealers, config, cards, () => 0);
    session.random = random;
    session.activeDealer = dealers.get(snapshot.dealer);
    session.currentState = snapshot.state;
    session.currentRound = snapshot.round;
    session.currentPhase = snapshot.phase;
    // A shop snapshot names the stage before it; older ones that left it out followed the
    // round's last stage, the only stage that had a shop then.
    session.shopAfter = snapshot.phase === shopPosition ? (snapshot.shopAfter ?? finalStage) : null;
    session.runStats = snapshot.stats ?? emptyRunStats;
    session.rewarded = snapshot.rewarded ?? null;
    session.runSeed = snapshot.seed;
    session.deckRecipe = snapshot.deckRecipe;
    session.randomCursor = snapshot.random;
    session.actions = ActionLedger.restore(snapshot.actions);
    // A save from before stage history (#1063) keeps its score as a known checkpoint.
    if (session.inStage && !snapshot.state.round.history) {
      const history = legacyStageHistory(
        snapshot.state.round,
        config.stage(snapshot.round, snapshot.phase as StageKind).plays,
      );
      if (history)
        session.currentState = {
          ...session.currentState,
          round: { ...session.currentState.round, history },
        };
    }
    session.passiveEvents.syncRack(snapshot.state.passiveRack);
    // A stage saved after it was decided already announced its outcome.
    session.decidedStage =
      session.inStage && roundOutcome(snapshot.state) !== "playing" ? session.stageKey : null;
    session.stockEmptyShop();
    return session;
  }

  /** Let failed actions rewind the session's random stream with them (#657). */
  attachRandomCheckpoints(checkpoints: RandomCheckpoints): void {
    this.randomCheckpoints = checkpoints;
  }

  /**
   * Hear every committed action's facts, in order, once it has committed (#755). A rolled-back or
   * invalid action publishes nothing. Returns a function that stops listening.
   */
  /**
   * Hear each committed action: its ordered facts, and (#1243) its metadata, including the
   * canonical command it committed. One-argument listeners are unaffected.
   */
  onCommitted(
    listener: (facts: readonly EventEnvelope[], metadata: CommittedMetadata) => void,
  ): () => void {
    this.committedListeners.add(listener);
    return () => this.committedListeners.delete(listener);
  }

  /** One listener's error never stops another hearing the facts, nor reaches the action. */
  private publish(facts: readonly EventEnvelope[], metadata: CommittedMetadata): void {
    for (const listener of Array.from(this.committedListeners)) {
      try {
        listener(facts, metadata);
      } catch (error) {
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  }

  /** The facts the last committed action recorded, in order, each in its envelope (#657). */
  get actionFacts(): readonly EventEnvelope[] {
    return this.lastFacts;
  }

  /** Why the last action failed and was rolled back, if it did (diagnostics only). */
  get actionFailure(): Error | null {
    return this.lastFailure;
  }

  /** The last committed action's ID (#881). */
  private lastActionId: string | null = null;
  /** This run instance's own token: action IDs restart with each run, so they need it (#881). */
  private readonly runToken = `run${++runInstances}`;

  /**
   * Resolve one action as a transaction (#657; doc/game-events.md, "Delivery order, cascades and
   * failure"): its state changes, rewards, use consumption and random draws are staged, and an
   * error rolls all of them back together and publishes nothing; the failure is kept for
   * diagnostics. A duplicate action ID is rejected without effect. `body` returns null for an
   * invalid action, which consumes nothing.
   */
  private transact<T>(
    kind: string,
    actionId: string | undefined,
    body: (action: ActionContext) => T | null,
    command?: { name: string; args: unknown },
  ): T | null {
    // A generated ID is fresh by construction; only a caller's own can be a duplicate.
    const id = actionId ?? this.actions.next(kind);
    if (actionId !== undefined && this.actions.has(id)) return null;
    // The command as called, captured now, before the caller or the body can change its arguments
    // (#1243); an action without a codec says so explicitly rather than being silently omitted.
    let descriptor: CommittedMetadata["command"];
    try {
      descriptor = command
        ? describeCommand(command.name, command.args)
        : { unavailable: `no command codec for ${kind}` };
    } catch (error) {
      descriptor = {
        unavailable: `${command!.name}: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    // The run's own fields as they are now (its state is immutable; arrays are replaced, not
    // mutated), restored wholesale if the action fails.
    const saved = Object.fromEntries(Object.entries(this));
    const mark = this.randomCheckpoints?.checkpoint();
    // The stage the action resolves in, fixed now: every fact it records carries it, and so does
    // its committed metadata (#1243 review), never the context after the action moved on.
    const resolvesIn = { stage: this.stageContext, round: this.currentRound };
    const metadataContext = deepFrozen({ ...resolvesIn, version: this.version });
    const action = new ActionContext(
      id,
      this.version,
      this.config.resolutionLimits ?? defaultResolutionLimits,
      resolvesIn,
    );
    // Facts are published only once the action has committed, outside the transaction, so no
    // presentation listener can run inside it or roll it back (doc/game-events.md, #755).
    let published: { facts: readonly EventEnvelope[]; metadata: CommittedMetadata } | null = null;
    try {
      this.activeAction = { context: action, phase: kind, batchId: null };
      // Everything evaluated inside the action is charged to its budget (#661 review).
      const result = withOperationCounter(
        // The event chain being delivered now, if any, names the cause in a diagnostic.
        (registration) => action.operate(registration, kind, this.passiveEvents.ancestry),
        () => body(action),
      );
      this.activeAction = null;
      if (result === null) return null;
      this.actions.remember(id);
      this.version++;
      this.lastActionId = id;
      this.lastFacts = action.facts;
      this.lastFailure = null;
      const checkpoint = this.randomCheckpoints?.checkpoint();
      published = {
        facts: action.facts,
        metadata: Object.freeze({
          actionId: id,
          kind,
          context: metadataContext,
          command: deepFrozen(descriptor),
          ...(checkpoint ? { checkpoint: deepFrozen({ ...checkpoint }) } : {}),
        }),
      };
      return result;
    } catch (error) {
      // Everything back as it was: the run's own fields, the queued events and the stream.
      Object.assign(this, saved);
      this.passiveEvents.clear();
      this.passiveEvents.syncRack(this.currentState.passiveRack);
      if (mark !== undefined) this.randomCheckpoints!.restore(mark);
      this.lastFailure = error instanceof Error ? error : new Error(String(error));
      this.activeAction = null;
      return null;
    } finally {
      if (published) this.publish(published.facts, published.metadata);
    }
  }

  /** The action's budget, in the shape the passive event queue counts against. */
  private budgetFor(action: ActionContext, phase: string) {
    return {
      deliver: (event: { type: string }, ancestry: readonly string[]) =>
        action.deliver(event, phase, ancestry),
      operate: (registration: string, ancestry: readonly string[]) =>
        action.operate(registration, phase, ancestry),
    };
  }

  /** Record the events an action delivered as its facts, in delivery order. */
  private recordDelivered(
    action: ActionContext,
    phase: string,
    delivered: readonly GameEvent[],
    batchId: string | null = null,
  ) {
    // Each fact names the fact it answered, from the parent the queue kept as it queued it
    // (#661 review); a fact from an earlier drain of this action is found the same way.
    for (const event of delivered) {
      if (event.blockId && event.reaction)
        this.playReactions?.push({ blockId: event.blockId, ...event.reaction });
      const cause = this.passiveEvents.parentOf(event);
      // A working-value capability belongs to the mutable phase, never to the recorded fact.
      const fact: GameEvent = { ...event };
      delete fact.working;
      const envelope = action.record(event.type, fact, {
        phase,
        parent: cause ? this.recordedFacts.get(cause) : null,
        batchId,
        // Ordered subjects, each once: the event's cards, or its block when it names no cards.
        subjectIds: [
          ...new Set([
            ...(event.cardIds ?? []),
            ...(event.cardIds?.length ? [] : [event.blockId ?? []].flat()),
          ]),
        ],
      });
      this.recordedFacts.set(event, envelope);
    }
  }

  /** The envelope recorded for each delivered event, so a follow-up can name its parent. */
  private recordedFacts = new WeakMap<GameEvent, EventEnvelope>();

  get dealer(): Dealer {
    return this.activeDealer;
  }

  get state(): GameState {
    return this.currentState;
  }

  /**
   * Destroy a block on the field, if its destructible trait allows `cause`. It costs no
   * play or discard and does not change the score; the block leaves a gap (nothing
   * settles) and goes to the discard pile, so a saved run still accounts for every card. Emits `block.destroyed`, not a discard event. Returns the removed block, or null when refused.
   */
  destroyBlock(blockId: string, cause: DestroyCause, actionId?: string): PlacedBlock | null {
    return this.transact("destroy", actionId, (context) => {
      const placed = this.currentState.field.find(({ block }) => block.id === blockId);
      if (!placed || !blockCanDestroy(placed.block, cause)) return null;
      // Permanent: the card leaves the run for good, as doc/game.md's "Destructible blocks"
      // requires; it never enters the discard pile or returns to the deck (#659).
      const next = removeCardForRun(this.currentState, blockId);
      if (!next) return null;
      this.currentState = next;
      // Two correlated facts: the authorized destruction, and the lower-level removal with its
      // reason. Both name the block and share this action's batch.
      const batchId = `${context.actionId}:destroy`;
      // Its configured destruction response, captured at commit for presentation (#879).
      const sound = blockDestroySound(placed.block);
      this.passiveEvents.emit({
        type: "block.destroyed",
        blockId,
        cause,
        ...(sound ? { sound } : {}),
      });
      this.passiveEvents.emit({ type: "block.removed", blockId, cause });
      const delivered = this.passiveEvents.drain(
        undefined,
        undefined,
        this.budgetFor(context, "destroy"),
      );
      // Recorded like any action's facts: each response names the fact that caused it.
      this.recordDelivered(context, "destroy", delivered, batchId);
      return placed;
    });
  }

  /** Developer console adjustment; never lets the persistent balance go below zero. */
  adjustCoins(delta: number): number {
    if (!Number.isSafeInteger(delta)) throw new Error("coin adjustment must be an integer");
    const coins = Math.max(0, this.currentState.coins + delta);
    this.currentState = { ...this.currentState, coins };
    return coins;
  }

  get round(): number {
    return this.currentRound;
  }

  get phase(): RunPhase {
    return this.currentPhase;
  }

  get positionOutcome(): RunPositionOutcome {
    return `run.position.${this.currentPhase}`;
  }

  get shopAfterStage(): StageKind | null {
    return this.shopAfter;
  }

  get stats(): RunStats {
    return this.runStats;
  }

  /** Final results from the last play, shared by the stage total and presentation. */
  /** The field the last play scored, captured before its after-score steps (#904). */
  /** The last committed action's ID: what its presentation responses are identified by (#881). */
  get lastCommittedActionId(): string | null {
    return this.lastActionId === null ? null : `${this.runToken}:${this.lastActionId}`;
  }

  get lastScoringField(): GameState["field"] {
    return this.scoringField;
  }

  get lastScoredLines(): readonly PassiveScoredLine[] {
    return this.scoredLines;
  }

  /** What the last discard committed, in order: the events presentation plays (#538). */
  get lastDiscardEvents(): readonly GameEvent[] {
    return this.discardEvents;
  }

  /** The rules that fired during the last discard, for presentation (#81). */
  get lastDiscardActivations(): readonly RuleActivation[] {
    return this.discardActivations;
  }

  get inStage(): boolean {
    return (stageKinds as readonly string[]).includes(this.currentPhase);
  }

  /** The run has moved on to a shop between stages. */
  get inShop(): boolean {
    return this.shopAfter !== null;
  }

  /**
   * The stage lifecycle events refer to: the current stage, or in a shop the stage that
   * opened it. Null after the run is over.
   */
  get stageContext(): StageContext | null {
    const kind = this.inStage ? (this.currentPhase as StageKind) : this.shopAfter;
    if (!kind) return null;
    // A stage's ordinal is its position in the configured stage order: the legacy kind handle is
    // mapped here, at the boundary, and nothing downstream compares it (#660).
    const ordinal = stageOrdinal(kind);
    return {
      round: this.currentRound,
      ordinal,
      instance: `${this.currentRound}.${ordinal}`,
      kind,
      dealer: this.activeDealer.name,
    };
  }

  private get stageKey(): string {
    return `${this.currentRound}:${this.currentPhase}`;
  }

  /** Emit a lifecycle event with the stage context and let the rack respond, in rack order. */
  private lifecycle(type: string, extra: Omit<GameEvent, "type" | "stage"> = {}): void {
    const stage = this.stageContext;
    this.passiveEvents.emit({ type, ...(stage ? { stage } : {}), ...extra });
    // Inside an action (a play's or discard's outcome), delivery shares its budget and records
    // its facts with it (#661 review); outside one (leaving the shop), it drains as before.
    const action = this.activeAction;
    const delivered = this.passiveEvents.drain(
      undefined,
      undefined,
      action ? this.budgetFor(action.context, action.phase) : undefined,
    );
    if (action) this.recordDelivered(action.context, action.phase, delivered, action.batchId);
  }

  /**
   * The fresh stage history's start as a captured point (#1305): consumers of committed facts see
   * the reset itself, with its resolved bounds, not only the next scoring play.
   */
  private stageHistoryStart(): Omit<GameEvent, "type" | "stage"> {
    const history = this.currentState.round.history;
    if (!history) return {};
    return {
      stageHistory: {
        generation: history.generation,
        plays: history.plays,
        targetScore: history.targetScore,
        play: history.start.play,
        delta: 0,
        total: history.start.total,
        reset: true,
      },
    };
  }

  /** Once a stage is decided, announce the final stage.won or stage.lost exactly once. */
  private announceOutcome(): void {
    if (!this.inStage || this.decidedStage === this.stageKey) return;
    const outcome = roundOutcome(this.currentState);
    if (outcome === "playing") return;
    this.decidedStage = this.stageKey;
    this.lifecycle(outcome === "won" ? "stage.won" : "stage.lost");
  }

  /** Where the session's random sequence has reached, recorded with the run (#134). */
  setRandomCursor(cursor: RandomCursor): void {
    this.randomCursor = cursor;
  }

  snapshot(): RunSnapshot {
    return {
      round: this.currentRound,
      phase: this.currentPhase,
      ...(this.shopAfter ? { shopAfter: this.shopAfter } : {}),
      dealer: this.activeDealer.name,
      state: this.currentState,
      stats: this.runStats,
      ...(this.rewarded ? { rewarded: this.rewarded } : {}),
      ...(this.runSeed === undefined ? {} : { seed: this.runSeed }),
      ...(this.deckRecipe === undefined ? {} : { deckRecipe: this.deckRecipe }),
      ...(this.randomCursor === undefined ? {} : { random: this.randomCursor }),
      actions: this.actions.state,
    };
  }

  /**
   * Pay a decided stage once: a win gives the completion bonus, held-material rewards and
   * stage-win passives; a loss gives held-material rewards only. A repeat returns the saved
   * ledger without adding coins. Null while the stage is still playing.
   */
  claimStageRewards(): StageReward | null {
    if (!this.inStage) return null;
    const outcome = roundOutcome(this.currentState);
    if (outcome === "playing") return null;
    // The final stage.won always comes before its reward.finalized.
    this.announceOutcome();
    const stage = this.stageKey;
    if (this.rewarded?.stage === stage) return this.rewarded.reward;
    // Passive rewards read the state before payment: an interest rule sees balanceBefore.
    const entries =
      outcome === "won"
        ? stageRewardLedger(
            this.currentState,
            this.config.stageReward,
            this.currentPhase as StageKind,
            this.stageContext ?? undefined,
            this.config.stageWonGrants,
          )
        : [
            ...materialHandRewardEntries(this.currentState),
            ...materialFieldRewardEntries(this.currentState),
          ];
    if (outcome === "lost" && entries.length === 0) return null;
    return this.settleStageRewards(entries);
  }

  /**
   * Settle a ledger once (#730; doc/presents.md, "Mixed reward ledger and sound"). Every
   * entry's effects commit their commands through the shared command path, the coins are paid,
   * and the paid-stage marker records the finalized receipt (with any granted object IDs), all
   * in one transaction: a failure leaves state, events and the random stream as they were, and
   * nothing is paid. Settling a paid stage again returns its receipt and changes nothing.
   */
  settleStageRewards(entries: readonly RewardEntry[]): StageReward | null {
    // Only a decided stage settles: never mid-play (it would spend the stage's marker) or in the
    // shop (whose key isn't a stage), whoever calls (#740 review).
    if (!this.inStage || roundOutcome(this.currentState) === "playing") return null;
    const stage = this.stageKey;
    if (this.rewarded?.stage === stage) return this.rewarded.reward;
    this.settlementFailed = false;
    const settled = this.transact("reward", undefined, (context) => {
      const finalized = entries.map((entry) => ({
        ...entry,
        effects: entry.effects.map((effect) => {
          const handler = rewardEffects.get(effect.id);
          const events = commitCommands(
            handler.commands?.(effect.config) ?? [],
            this.commandTarget,
          );
          // The grant's own facts (passive.installed, ...) are delivered and recorded like any
          // command's, inside this settlement (#740 review).
          for (const event of events) this.passiveEvents.emit(event);
          // Delivered through the rule-committing path, so a passive's rules on these facts
          // commit their commands too, inside this settlement (#740 review).
          this.drainPhase(context, "reward", `${context.actionId}:reward`);
          return handler.receipt
            ? { ...effect, config: handler.receipt(effect.config, events) }
            : effect;
        }),
      }));
      // The wallet as the grants (and anything they set off) left it: the receipt's balances
      // then match the wallet, and still differ by exactly the ledger's coin effects (#740 review).
      const balanceBefore = this.currentState.coins;
      const paid = ledgerTotal(finalized);
      const balance = balanceBefore + paid;
      this.currentState = { ...this.currentState, coins: balance };
      this.rewarded = { stage, reward: { entries: finalized, balanceBefore, balance } };
      this.lifecycle("reward.finalized", {
        reward: { coins: paid, balanceBefore, balance },
      });
      return this.rewarded.reward;
    });
    this.settlementFailed = settled === null;
    return settled;
  }

  /** The last settlement rolled back (it threw, or ran out of budget); nothing was paid. */
  private settlementFailed = false;

  useDealer(name: string): void {
    this.activeDealer = this.dealers.get(name);
  }

  /** Install a block in the ordered rack and update its event subscriptions. */
  installPassive(block: PassiveBlock): boolean {
    if (block.traits.rackResident?.zone !== "passive-rack") return false;
    // A full rack takes no more (its capacity comes from the mode's passive rack trait).
    if (this.currentState.passiveRack.length >= this.rackCapacity) return false;
    if (this.currentState.passiveRack.some(({ id }) => id === block.id)) return false;
    this.currentState = {
      ...this.currentState,
      passiveRack: [...this.currentState.passiveRack, block],
    };
    this.passiveEvents.syncRack(this.currentState.passiveRack);
    return true;
  }

  /** How many passives the rack can hold (Infinity when the run sets no limit). */
  get rackCapacity(): number {
    return this.config.rackCapacity ?? Infinity;
  }

  /** The current stage's paid rewards, once claimed (see claimStageRewards); else null. */
  get stageReward(): StageReward | null {
    return this.rewarded?.stage === this.stageKey ? this.rewarded.reward : null;
  }

  /**
   * Whether a passive may be sold now: not once the run is over, and not while a won stage's
   * rewards are unpaid (selling a passive that pays on a stage win before the payout would
   * quietly lose its row).
   */
  get canSellPassives(): boolean {
    return this.currentPhase !== "over" && !this.stageRewardsPending;
  }

  /** In a shop with no stock: stock it under the run's rules (none when they don't say how). */
  private stockEmptyShop(): void {
    if (!this.inShop || this.currentState.shopStock !== undefined) return;
    this.currentState = (this.config.stockShop ?? ((state) => state))(
      this.currentState,
      this.random,
      this.round,
    );
  }

  /** A stage is won but its rewards are not yet paid (see claimStageRewards). */
  get stageRewardsPending(): boolean {
    if (!this.inStage || roundOutcome(this.currentState) !== "won") return false;
    return this.rewarded?.stage !== `${this.currentRound}:${this.currentPhase}`;
  }

  /**
   * Sell an installed passive (issue #16): remove that exact block from the rack and add its
   * sell value to the coins. Not a discard: no discard pile, plays or discards are touched.
   * Possible at any time in a run (not after it is over). Returns the coins gained, or null
   * when nothing was sold (unknown block, or the run is over).
   */
  sellPassive(passiveId: string): number | null {
    if (!this.canSellPassives) return null;
    const rack = this.currentState.passiveRack;
    const passive = rack.find(({ id }) => id === passiveId);
    if (!passive) return null;
    // The resale policy prices it; a bad price must not corrupt the balance (a save would
    // then not load), so resaleValue refuses one with null.
    const price = resaleValue(passive, this.config.resaleModifiers);
    if (price === null) return null;
    this.currentState = {
      ...this.currentState,
      passiveRack: rack.filter(({ id }) => id !== passiveId),
      coins: this.currentState.coins + price,
    };
    this.passiveEvents.syncRack(this.currentState.passiveRack);
    return price;
  }

  /** What an offer's kind may read from the run to price and receive it (#67). */
  get offerRun(): OfferRun {
    return {
      round: this.round,
      rackCapacity: this.rackCapacity,
      handSize: this.activeDealer.handSize,
    };
  }

  /** Whether the coins held cover this shop offer's price (false for an offer not in stock). */
  canAfford(id: string): boolean {
    const offer = this.currentState.shopStock?.find(({ block }) => block.id === id);
    if (!offer) return false;
    const price = offerKind(offer).price(offer.block, this.offerRun);
    return Number.isSafeInteger(price) && price >= 0 && this.currentState.coins >= price;
  }

  /**
   * Buy an offer into the place its kind goes (the hand or the rack). Refused, leaving the state
   * untouched, when dropped elsewhere, unaffordable, or when it doesn't fit there.
   */
  /**
   * Why buying this offer by dropping it on `destination` would be refused (#481), or null when it
   * would succeed. Side-effect free, from the same rules `buyShopOffer` applies, in this order,
   * the first that applies winning: `closed` (not in the shop), `unknown-offer`,
   * `wrong-destination`, `unaffordable`, then the offer kind's own reason (`rack-full`,
   * `already-owned`, `locked`), else `refused`.
   */
  purchaseVerdict(id: string, destination: OfferDestination): { reason: string } | null {
    const offer = this.inShop
      ? this.currentState.shopStock?.find(({ block }) => block.id === id)
      : undefined;
    const kind = offer && offerKind(offer);
    const run = this.offerRun;
    const price = offer && kind ? kind.price(offer.block, run) : Number.NaN;
    const checks: (() => string | null)[] = [
      () => (this.inShop ? null : "closed"),
      () => (offer ? null : "unknown-offer"),
      () => (destination === kind!.destination ? null : "wrong-destination"),
      () =>
        Number.isSafeInteger(price) && price >= 0 && this.currentState.coins >= price
          ? null
          : "unaffordable",
      () => kind!.refusal?.(this.currentState, offer!.block, run) ?? null,
      () => (kind!.receive(this.currentState, offer!.block, run) ? null : "refused"),
    ];
    const reason = checks.reduce<string | null>((found, check) => found ?? check(), null);
    return reason ? { reason } : null;
  }

  buyShopOffer(id: string, destination: OfferDestination): ShopOffer | null {
    if (this.purchaseVerdict(id, destination)) return null;
    const offer = this.currentState.shopStock!.find(({ block }) => block.id === id)!;
    const kind = offerKind(offer);
    const run = this.offerRun;
    const price = kind.price(offer.block, run);
    const received = kind.receive(this.currentState, offer.block, run);
    if (!received) return null;
    this.currentState = {
      ...received,
      shopStock: received.shopStock?.filter(({ block }) => block.id !== id),
      coins: received.coins - price,
    };
    this.passiveEvents.syncRack(this.currentState.passiveRack);
    return offer;
  }

  /** Retire legacy definitions, then fill empty slots while keeping active blocks in order. */
  fillPassiveRack(targetSize: number): void {
    const active = this.currentState.passiveRack.filter(
      ({ definitionId }) => !passiveDefinitions.get(definitionId).retired,
    );
    if (active.length !== this.currentState.passiveRack.length) {
      this.currentState = { ...this.currentState, passiveRack: active };
      this.passiveEvents.syncRack(active);
    }
    const missing = Math.max(
      0,
      Math.min(targetSize, this.rackCapacity) - this.currentState.passiveRack.length,
    );
    const owned = this.currentState.passiveRack.map(({ definitionId }) => definitionId);
    for (const definition of randomPassiveDefinitions(missing, this.random, this.round, owned)) {
      this.installPassive(createPassiveBlock(definition.id, this.freePassiveId()));
    }
  }

  /** What a fired rule's commands may change in this run (src/rule-commands.ts). */
  private readonly commandTarget: CommandTarget = ((run: GameRun) => ({
    get state() {
      return run.currentState;
    },
    update: (state: GameState) => void (run.currentState = state),
    grantUnownedPassive: () => run.grantUnownedPassive(),
    random: () => run.random(),
    get round() {
      return run.currentRound;
    },
    allocateId: (base: string) => run.freeCardId(base),
  }))(this);

  /**
   * An ID no card the run holds or has held uses: in a zone, removed, retired, generated or
   * stored inside a container (#651). `<base>.<n>`, counting up.
   */
  private freeCardId(base: string): string {
    const state = this.currentState;
    const cards = [
      ...state.field.map(({ block }) => block),
      ...state.hand,
      ...state.deck,
      ...state.discardPile,
      ...(state.generatedCards ?? []),
      ...(state.retiredActives ?? []),
    ];
    const taken = new Set([
      ...cards.map(({ id }) => id),
      ...cards.flatMap((card) =>
        [card.traits.opaqueContainer ?? []].flat().map(({ payload }) => payload.id),
      ),
      ...(state.removedCards ?? []),
    ]);
    let n = 1;
    while (taken.has(`${base}.${n}`)) n++;
    return `${base}.${n}`;
  }

  /** A passive instance id no installed passive has: `passive.<n>`, from the rack size up. */
  private freePassiveId(): string {
    const taken = new Set(this.currentState.passiveRack.map(({ id }) => id));
    let serial = this.currentState.passiveRack.length + 1;
    while (taken.has(`passive.${serial}`)) serial++;
    return `passive.${serial}`;
  }

  /** Install one random passive the rack doesn't hold; the event it causes, if any. */
  private grantUnownedPassive(): GameEvent[] {
    const owned = this.currentState.passiveRack.map(({ definitionId }) => definitionId);
    const chosen = randomPassiveDefinitions(1, this.random, this.round, owned)[0];
    if (!chosen) return [];
    const id = this.freePassiveId();
    // A full rack refuses it: nothing was installed, so nothing is reported (#566 review).
    if (!this.installPassive(createPassiveBlock(chosen.id, id))) return [];
    return [{ type: "passive.installed", blockId: id }];
  }

  /**
   * The material changes the last play committed, in delivery order, for presentation (#366):
   * every delivered fact carrying a `reaction`, whoever caused it (a material reaction, or a
   * rack item's conversion, #988), so the presenter redraws each changed block.
   */
  lastReactions: readonly AppliedReaction[] = [];
  /**
   * The last committed play's placed identities, in placement order, after any opening replaced a
   * wrapper with its revealed card (#1270): presentation matches each played source to what
   * actually landed by position, never by the source's own identity.
   */
  lastPlacedOrder: readonly string[] = [];
  /** The play being resolved collects its delivered material changes here. */
  private playReactions: AppliedReaction[] | null = null;
  /** The aggregate rules that changed the last play's total, for presentation. */
  lastTotalActivations: readonly RuleActivation[] = [];
  /** The steps the composed playfield controllers attached, for the run's lifetime. */
  private readonly playPhases: PlayPhases;

  /**
   * Play from the hand, resolved as one transaction (#657): invalid plays consume nothing; an
   * error anywhere in scoring, reactions or listeners rolls the whole play back. `actionId`
   * identifies the submission, so a duplicate is rejected.
   */
  play(action: PlayAction, actionId?: string): GameState | null {
    if (!this.inStage) return null;
    try {
      return this.transact("play", actionId, (context) => this.resolvePlay(action, context), {
        name: "play",
        args: action,
      });
    } finally {
      this.playReactions = null;
    }
  }

  /**
   * A play's model phases, in the documented order (#658; doc/game-events.md, "Resolution order
   * for a play"): placement, before score (its configured steps), scoring, after score (its
   * configured steps), then settlement, with play.completed last. Each phase's follow-ups are
   * drained before the next begins. Nothing waits for presentation.
   */
  private resolvePlay(action: PlayAction, context: ActionContext): GameState | null {
    // A group names its primary card first; one that doesn't is refused, so every fact names
    // what was actually placed (#695 review).
    if (action.cardIds?.length && action.cardIds[0] !== action.cardId) return null;
    // Placed, not scored (#925): the phases below resolve first, then the run scores once.
    const next = this.activeDealer.place(this.currentState, action);
    if (!next) return null;
    // The placed identities in placement order. An opening replacement (#926) puts the revealed
    // identity in its wrapper's place, so every later phase sees it once; each fact receives a
    // captured copy, so listeners can't change the play (#682 review).
    const order = [...(action.cardIds?.length ? action.cardIds : [action.cardId])];
    const placedSet = new Set(order);
    const placed = () => captured([...order]);
    const phases = this.playPhases;
    const steps: PlayStepContext = {
      target: this.commandTarget,
      placed: placedSet,
      placedOrder: order,
      replacePlaced(from, to) {
        const at = order.indexOf(from);
        if (at < 0) throw new Error(`replacePlaced: "${from}" was not placed this play`);
        if (placedSet.has(to)) throw new Error(`replacePlaced: "${to}" is already placed`);
        order[at] = to;
        placedSet.delete(from);
        placedSet.add(to);
      },
      pending: [],
      reactions: [],
      scoring: [],
      random: this.random,
    };
    const reactions: AppliedReaction[] = [];
    this.playReactions = reactions;
    // The score before this play, which the scoring phase adds the play's points to. Placement
    // scores nothing, so placement and pre-score steps see the score as it was (#682, #925).
    const scoreBefore = this.currentState.round.score;
    this.currentState = next;

    // 1. Placement: the batch once, then each block in placement order.
    const batchId = `${context.actionId}:play`;
    // Each fact carries the block snapshots registered selectors read (`event-blocks`, #682 review).
    // Captured copies, deeply frozen before delivery: a listener can't reach the model through
    // them, and a rollback can't be undone by a shared nested object (#682 review).
    const placedBlocks = () =>
      captured(
        order.flatMap(
          (id) => this.currentState.field.find(({ block }) => block.id === id)?.block ?? [],
        ),
      );
    const blocksNow = placedBlocks();
    this.passiveEvents.emit({
      type: "play.placed",
      blockId: action.cardId,
      cardIds: placed(),
      blocks: blocksNow,
    });
    for (const block of blocksNow)
      this.passiveEvents.emit({
        type: "block.placed",
        blockId: block.id,
        blocks: captured([block]),
      });
    this.drainPhase(context, "placement", batchId);

    // 2. Opening: each placed block's registered opening, in placement order, before any material
    //    phase (#926; doc/game-events.md, "Resolve opening/replacement").
    this.runSteps(phases.opening ?? [], steps, context, "opening", batchId);

    // 3. Before score: its configured steps (countdown deductions record pending triggers).
    this.passiveEvents.emit({
      type: "play.beforeScore",
      cardIds: placed(),
      blocks: placedBlocks(),
    });
    this.drainPhase(context, "beforeScore", batchId);
    this.runSteps(phases.beforeScore, steps, context, "beforeScore", batchId);

    // 3. Score the resolved field; the pure scorer is unchanged. Each line, then all, then the
    //    total applied once.
    // Each committed line's activations numbered under this action, so a line scored again by
    // a later play gets new IDs (#858 review).
    this.scoringField = this.currentState.field;
    this.scoredLines = (this.config.scoreLines ?? scoreFieldWithPassives)(
      this.currentState.field,
      this.currentState.passiveRack,
      undefined,
      this.random,
    ).map((scored) => ({
      ...scored,
      activations: numberActivations(
        scored.activations,
        `${context.actionId}:line:${scored.blockIds.join(",")}`,
      ),
    }));
    const gained = this.scoredLines.reduce((sum, line) => sum + line.points, 0);
    // Each line with the score context the `scored-line` selector reads, then all lines; their
    // hooks and follow-ups resolve before the total is applied.
    const lines = this.scoredLines.map(({ line }) => line);
    for (const scored of this.scoredLines) {
      this.passiveEvents.emit({
        type: "score.lineFinalized",
        amount: scored.points,
        cardIds: captured([...scored.blockIds]),
        score: captured({ line: scored.line, intersections: crossingCells(scored.line, lines) }),
      });
      // Each contributing block, in board order; kickers get none (#1532; doc/alchemy-poker.md,
      // "Callback points and event semantics").
      const contributing = new Set(scored.contributingIds);
      for (const id of scored.blockIds.filter((blockId) => contributing.has(blockId)))
        this.passiveEvents.emit({
          type: "score.blockScored",
          blockId: id,
          line: captured({
            blockIds: [...scored.blockIds],
            hand: scored.hand,
            points: scored.points,
          }),
        });
    }
    this.passiveEvents.emit({ type: "score.allLinesFinalized", amount: gained });
    this.drainPhase(context, "score", batchId);
    // The working aggregate: score.beforeTotalApplied may change the play's delta, never a
    // finalized line. It is delivered like any phase, to its subscribers in order: each
    // listener's rules read and write the working total and commit their commands before the
    // next listener runs (#697 review). The result is rounded once, never below zero.
    let working = gained;
    const aggregate: RuleActivation[] = [];
    this.passiveEvents.emit({
      type: beforeTotalPhase,
      amount: gained,
      working: Object.freeze({
        read: () => working,
        write: (value: number) => {
          working = value;
        },
      }),
    });
    this.drainPhase(context, "score", batchId, aggregate);
    this.lastTotalActivations = aggregate;
    const total = { value: Math.max(0, Math.round(working)) };
    this.runStats = recordPlay(this.runStats, total.value, order.length);
    this.currentState = {
      ...this.currentState,
      round: {
        ...this.currentState.round,
        score: scoreBefore + total.value,
        // The scoring commit owns the stage history, in the same transaction (#1063).
        ...(this.currentState.round.history
          ? {
              history: appendStagePlay(this.currentState.round.history, {
                actionId: context.actionId,
                delta: total.value,
              }),
            }
          : {}),
      },
    };
    const history = this.currentState.round.history;
    const point = history?.entries.at(-1);
    this.passiveEvents.emit({
      type: "score.totalApplied",
      amount: total.value,
      ...(history && point
        ? {
            stageHistory: {
              generation: history.generation,
              // The stage's resolved bounds travel with every point (#1305).
              plays: history.plays,
              targetScore: history.targetScore,
              play: point.play,
              delta: point.delta,
              total: point.total,
            },
          }
        : {}),
    });
    this.drainPhase(context, "score", batchId);
    // The finalized rows as captured at the total, for post-score steps (#1532): blocks from the
    // scored field, so they are the materials before any post-score change.
    steps.scoring = captured(
      this.scoredLines.map(({ blockIds, line, contributingIds, hand, points }) => ({
        blockIds: [...blockIds],
        blocks: [...line.blocks],
        contributingIds: [...contributingIds],
        hand,
        points,
      })),
    );

    // 4. After score: its configured steps (recipes when composed, reactions, then pending
    //    detonations).
    this.passiveEvents.emit({ type: "play.afterScore", cardIds: placed(), blocks: placedBlocks() });
    this.drainPhase(context, "afterScore", batchId);
    this.runSteps(phases.afterScore, steps, context, "afterScore", batchId);
    this.lastReactions = reactions;
    this.lastPlacedOrder = Object.freeze([...order]);
    this.playReactions = null;

    // 5. Settle: the stage outcome, then play.completed last, both in the settle phase and batch.
    this.activeAction = { ...this.activeAction!, phase: "settle", batchId };
    this.announceOutcome();
    this.passiveEvents.emit({ type: "play.completed", blockId: order[0], cardIds: placed() });
    this.drainPhase(context, "settle", batchId);
    return this.currentState;
  }

  /** Run a phase's configured steps in order, draining each one's follow-ups before the next. */
  private runSteps(
    names: readonly string[],
    steps: PlayStepContext,
    context: ActionContext,
    phase: string,
    batchId: string,
  ): void {
    for (const name of names) {
      const config = this.playPhases.stepConfig?.get(name);
      for (const event of playSteps.get(name)(steps, config)) this.passiveEvents.emit(event);
      this.drainPhase(context, phase, batchId);
    }
  }

  /** Deliver and record what is queued, as this phase's facts, against the action's budget. */
  private drainPhase(
    context: ActionContext,
    phase: string,
    batchId: string,
    activations: RuleActivation[] = [],
  ): void {
    this.recordDelivered(
      context,
      phase,
      this.passiveEvents.drain(
        undefined,
        (block, event) => this.commitRules(block, event, activations),
        this.budgetFor(context, phase),
      ),
      batchId,
    );
  }

  /**
   * A listener's registered event rules, evaluated and their commands committed as it resolves,
   * so its follow-ups drain before the phase ends (#682 review; as discard does, #170).
   */
  private commitRules(
    block: PassiveBlock,
    event: GameEvent,
    activations: RuleActivation[] = [],
  ): GameEvent[] {
    // Every rule it evaluates is charged by the action's counter (see transact).
    // A mutable phase's working value, if the event carries one, is read and written back.
    const { value, activations: fired } = resolvePassiveRules(
      block,
      event,
      this.random,
      event.working?.read() ?? 0,
    );
    event.working?.write(value);
    // Each activation's commands commit in order, and what they actually did joins its outcomes
    // (a grant, or an explicit nothing); then each is numbered within its action (#483).
    const events: GameEvent[] = [];
    const committed = fired.map((activation) => {
      const result = commitCommandsWithOutcomes(
        activation.commands,
        sourcedTarget(this.commandTarget, block.id),
      );
      events.push(...result.events);
      return { ...activation, outcomes: [...activation.outcomes, ...result.outcomes] };
    });
    activations.push(
      ...numberActivations(
        committed,
        this.activeAction?.context.actionId ?? "action",
        activations.length,
      ),
    );
    return events;
  }

  /**
   * Give one card a new material for the rest of the run (#387): in hand, on the field, in the
   * deck or discard pile, kept through later stages and saves. Null, changing nothing, when
   * the card isn't in the run or already has that material.
   */
  changeCardMaterial(cardId: string, material: BlockMaterial): GameState | null {
    const next = changeCardMaterial(this.currentState, cardId, material);
    if (next) this.currentState = next;
    return next;
  }

  /**
   * Give one card a state bonus (#365), replacing any it had, kept through later stages and
   * saves. Null, changing nothing, when the card isn't in the run or already has it.
   */
  setCardStateBonus(cardId: string, bonusId: string): GameState | null {
    const next = setCardStateBonus(this.currentState, cardId, bonusId);
    if (next) this.currentState = next;
    return next;
  }

  /**
   * Use a rack item on a card (#389): a transmogrifier changes its material. One use is spent;
   * an item with none left leaves the rack. Null, changing nothing, when it is refused.
   */
  applyRackItem(itemId: string, cardId: string): GameState | null {
    // A committed action (#539): its facts publish once it has, so presentation hears them.
    return this.transact(
      "useItem",
      undefined,
      () => {
        // The material-change operation returns its own committed facts (#539): nothing is
        // inferred from the state afterwards.
        const used = useRackItem(this.currentState, itemId, cardId);
        if (!used) return null;
        this.currentState = used.state;
        for (const { type, ...fact } of used.events) this.lifecycle(type, fact);
        const next = used.state;
        return next;
      },
      // Its canonical command (#1246): captured as called, published only if the use commits.
      { name: "applyRackItem", args: { itemId, cardId } },
    );
  }

  /** Discard one card, or several as one discard. */
  /** Discard from the hand, resolved as one transaction (#657); see `play`. */
  discard(cardIds: string | readonly string[], actionId?: string): GameState | null {
    if (!this.inStage) return null;
    return this.transact("discard", actionId, (context) => this.resolveDiscard(cardIds, context), {
      name: "discard",
      args: { cardIds: typeof cardIds === "string" ? [cardIds] : cardIds },
    });
  }

  private resolveDiscard(
    cardIds: string | readonly string[],
    context: ActionContext,
  ): GameState | null {
    const ids = new Set(typeof cardIds === "string" ? [cardIds] : cardIds);
    const discarded = this.currentState.hand.filter(({ id }) => ids.has(id));
    const next = this.activeDealer.discard(this.currentState, cardIds);
    if (next) {
      this.currentState = next;
      // One fact per card actually moved, in selection order, then the once-per-action batch
      // (#659; doc/game-events.md, "Lifecycle vocabulary and extension").
      for (const block of discarded)
        this.passiveEvents.emit({ type: "block.discarded", blockId: block.id, blocks: [block] });
      this.passiveEvents.emit({
        type: "discard.completed",
        cardIds: discarded.map(({ id }) => id),
        blocks: discarded,
      });
      // Each listener's fired rules are committed as they resolve, left to right (#170).
      this.discardActivations = [];
      this.discardEvents = this.passiveEvents.drain(
        128,
        (block, event) => this.commitRules(block, event, this.discardActivations),
        this.budgetFor(context, "discard"),
      );
      this.recordDelivered(context, "discard", this.discardEvents, `${context.actionId}:discard`);
      this.announceOutcome();
    }
    return next ? this.currentState : null;
  }

  /** Refill up to the dealer's hand size, appending new cards after the survivors. */
  refillHand(): CardBlock[] {
    if (!this.inStage) return [];
    // Its own committed action (#1244; doc/experiments/command-journal.md, "Refill is an explicit
    // separate step"): state and random checkpoint share the transaction, and the canonical
    // command publishes with no facts. Drawing nothing (a full hand, an empty deck) is a true
    // no-op: nothing commits and nothing is published.
    return (
      this.transact(
        "refillHand",
        undefined,
        () => {
          const result = this.activeDealer.refillHand(this.currentState);
          if (!result.drawn.length) return null;
          this.currentState = result.state;
          return result.drawn;
        },
        { name: "refillHand", args: {} },
      ) ?? []
    );
  }

  /**
   * Move a hand card to another position. Not a play or discard: no counters, score,
   * deck or card identity change. Returns false for an invalid move.
   */
  reorderHand(from: number, to: number): boolean {
    const hand = moveItem(this.currentState.hand, from, to);
    if (!hand) return false;
    // A move to where it already is changes nothing: valid, but no committed step (#1245).
    if (from === to) return true;
    // One committed action with no facts (#1245; doc/experiments/command-journal.md): its
    // canonical command is published, so a journal can replay it.
    return (
      this.transact(
        "reorderHand",
        undefined,
        () => {
          this.currentState = { ...this.currentState, hand };
          return true;
        },
        { name: "reorderHand", args: { from, to } },
      ) !== null
    );
  }

  /**
   * Move an installed passive to another rack slot (issue #4). Like a hand reorder this is not
   * a play, discard, sale or score: only the rack's order changes, and with it the order in
   * which passives resolve (scoring, rewards and events all read the rack left to right).
   * Refused once the run is over, like selling.
   */
  reorderPassive(from: number, to: number): boolean {
    if (this.currentPhase === "over") return false;
    const passiveRack = moveItem(this.currentState.passiveRack, from, to);
    if (!passiveRack) return false;
    if (from === to) return true;
    // Committed like a hand reorder (#1245): the rack order later responses follow is replayable.
    return (
      this.transact(
        "reorderPassive",
        undefined,
        () => {
          this.currentState = { ...this.currentState, passiveRack };
          this.passiveEvents.syncRack(passiveRack);
          return true;
        },
        { name: "reorderPassive", args: { from, to } },
      ) !== null
    );
  }

  /**
   * Developer shortcut (console `win` and `lose`): decide the current stage now, by
   * meeting its target score or by spending its last play. False outside a stage.
   */
  forceOutcome(outcome: "won" | "lost"): boolean {
    if (!this.inStage) return false;
    const { round } = this.currentState;
    this.currentState = {
      ...this.currentState,
      round:
        outcome === "won"
          ? { ...round, score: Math.max(round.score, round.targetScore) }
          : { ...round, score: Math.min(round.score, round.targetScore - 1), movesLeft: 0 },
    };
    this.announceOutcome();
    return true;
  }

  /**
   * Move on once the current stage is decided: a win opens its shop; a loss ends the
   * session. Returns false while still playing.
   */
  advance(): boolean {
    if (!this.inStage) return false;
    const outcome = roundOutcome(this.currentState);
    if (outcome === "playing") return false;
    this.announceOutcome();
    this.claimStageRewards();
    // A settlement that rolled back pays nothing: stay on the decided stage, so it can be
    // settled again, rather than progressing past it and losing the payout (#740 review). A
    // loss with nothing to pay settles nothing, and still proceeds.
    if (this.settlementFailed) return false;
    // The progression itself is one transaction, like a play (doc/outcome-presentation.md,
    // "Finish the model before presenting it"): its facts publish once it has committed, and a
    // failure rolls back state and RNG and publishes nothing (#878).
    return outcome === "lost"
      ? this.transact("endRun", undefined, () => {
          // The terminal fact, recorded while the final stage is still the context.
          this.lifecycle("run.ended", { result: "lost" });
          this.currentPhase = "over";
          return true;
        }) === true
      : this.transact("enterShop", undefined, () => {
          this.shopAfter = this.currentPhase as StageKind;
          // The stage (and, after the round's last stage, the round) has ended: rewards are
          // settled, so its retained cards expire before the table clears (#505).
          // Then the survivors whose reset is scheduled now revert (#506).
          const ended = retentionsEndingAfter(!nextStage(this.shopAfter));
          this.currentState = this.clearTable(
            resetAtBoundary(expireRetained(this.currentState, ended), ended),
          );
          this.currentPhase = shopPosition;
          // The round's last stage completes the round; no stage is named for it.
          if (!nextStage(this.shopAfter)) this.runStats = recordRoundComplete(this.runStats);
          this.lifecycle("shop.entered");
          this.stockEmptyShop();
          return true;
        }) === true;
  }

  /** Leave a shop for the next stage, or stage 1 of the next round after a boss. */
  leaveShop(actionId?: string): boolean {
    if (this.currentPhase !== "shop") return false;
    // One transaction (#878): leaving commits ownership, the next stage's deal and its RNG
    // together, and records shop.left once; a failure rolls all of it back, publishing nothing.
    return this.transact("leaveShop", actionId, () => this.resolveLeaveShop()) === true;
  }

  private resolveLeaveShop(): true {
    const completed = this.shopAfter ?? finalStage;
    const next = nextStage(completed);
    // Each unbought offer's kind says what leaving does with it (borrowed cards go back to the
    // deck). Undefined stock means a later shop generates fresh stock, including after a skip.
    const stock = this.currentState.shopStock ?? [];
    // What actually left, captured now for presentation (the burn) to present later.
    const outgoingStock = stock.map(({ kind, block }) => ({ kind, blockId: block.id }));
    const destination = {
      round: next ? this.currentRound : this.currentRound + 1,
      stage: next ?? stageKinds[0],
    };
    this.currentState = {
      ...stock.reduce(
        (state, offer) => offerKind(offer).unbought(state, offer.block),
        this.currentState,
      ),
      shopStock: undefined,
    };
    // Leaving the round's last shop ends the round, under the run's discard pile policy; then
    // round-scoped card state resets through its registered handlers (#383).
    if (!next)
      this.currentState = resetRoundState(
        discardPileAtRoundEnd[this.config.discardPileAfterShop](this.currentState),
      );
    this.lifecycle("shop.left", { outgoingStock, destination });
    if (!next) this.currentRound++;
    this.shopAfter = null;
    this.startStage(destination.stage);
    return true;
  }

  private startStage(kind: StageKind): void {
    const setup = this.config.stage(this.currentRound, kind);
    // The dealer's reset replaces the round; the next history's generation follows this one.
    const previous = this.currentState.round.history;
    this.activeDealer = this.dealers.get(setup.dealer);
    this.currentState = this.activeDealer.startStage(
      this.clearTable(this.currentState),
      setup,
      this.random,
    );
    this.currentState = withStageHistory(this.currentState, setup, previous);
    this.currentPhase = kind;
    this.passiveEvents.syncRack(this.currentState.passiveRack);
    this.lifecycle("stage.started", this.stageHistoryStart());
  }

  /** Return the field to the deck, and the hand as the run's hand policy says. */
  private clearTable(state: GameState): GameState {
    // Stage-scoped card state (doneness, #372) resets through its registered handlers; the
    // stage's rewards have been read by now.
    const reset = resetStageState(state);
    // Each field card goes to its owner (#424): the deck's back to the deck, a generated
    // card out of play.
    const cleared = clearField(reset);
    return handAtStageEnd[this.config.handAtStageEnd](cleared);
  }
}

/** The run position between stages. Its own until phases leave GameRun (#36). */
const shopPosition: RunPhase = "shop";

/** The round's last stage, after whose shop the next round begins. */
const finalStage: StageKind = stageKinds[stageKinds.length - 1];

/** The stage after this one in the round; none after the last. */
function nextStage(completed: StageKind): StageKind | undefined {
  return stageKinds.find((_, index) => index > 0 && stageKinds[index - 1] === completed);
}

/** What each hand policy does with the cards still in hand when a stage ends. */
const handAtStageEnd: Record<RunRules["handAtStageEnd"], (state: GameState) => GameState> = {
  "return-to-deck": (state) => ({ ...state, hand: [], deck: [...state.deck, ...state.hand] }),
};

/** What each discard pile policy does when a round ends. */
const discardPileAtRoundEnd: Record<
  RunRules["discardPileAfterShop"],
  (state: GameState) => GameState
> = {
  "keep-out": (state) => state,
  "return-to-deck": (state) => ({
    ...state,
    deck: [...state.deck, ...state.discardPile],
    discardPile: [],
  }),
};
