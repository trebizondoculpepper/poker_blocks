import type { StageGrant } from "./stage-rewards";
import { alchemyMaterialPool } from "./alchemy/recipe-source";
import type { PlayfieldRockingConfig } from "./playfield-rocking";
import type { ShopOfferPresentationConfig } from "./shop-offer-presentation";
import type { DropTargetGuideConfig } from "./visual/drop-target-guide";
import type { BlockTitleConfig } from "./scene-traits/block-title";
import type { SpringAnchorSettings } from "./traits/spring-anchor";
import type { DragSourceConfig, DropTargetConfig } from "./drag-drop";
import type { DevDropInspectorConfig } from "./scene-traits/dev-drop-inspector";
import type { DevTrialReadoutsConfig } from "./scene-traits/dev-trial-readouts";
import type { BenchScenario, DevBenchPanelConfig } from "./scene-traits/dev-bench-panel";
import { scenarioVersion, type ScenarioDefinition } from "./dev-scenario";
import "./trial-modifiers";
import type { ActionHistoryConfig } from "./scene-traits/action-history";
import type { FirstPlayPromptConfig } from "./scene-traits/first-play-prompt";
import type { DevHudStyleAuditionConfig, HudStyleConfig } from "./scene-traits/hud-style";
/**
 * A game mode defines the available scenes and start scene, plus mode-wide traits for a run.
 * `?mode=...` selects a developer mode; `?room=...` remains a backwards-compatible alias.
 */
import { Registry } from "./core/registry";
import { auditionSizingProfile, type ReferenceSizingProfile } from "./block-menu/menu-sizing";
import type { RoundPanelConfig, ShopExitConfig } from "./hud-panels";
import type { GameFlow } from "./game-flow";
import type { MusicFilter, MusicOperation } from "./audio/music-controller";
import type { SoundEffectId } from "./audio/sfx-registry";
import type { BlockMaterial } from "./materials";
import type { RunFlowOutcome } from "./game-run";
import type { RunSetupStep } from "./run-setup";
import { saveKey } from "./save";
import type { Scene } from "./scenes";
import type { DestroyCause } from "./traits/destructible";
import { standardGameFlow } from "./standard-game-flow";
import { defaultGenerationCutoff } from "./alchemy/generation";
import type { AlchemyMaterialsTrait } from "./alchemy/mode-materials";
import { alchemyPlayfieldId } from "./alchemy/playfield-materials";
import type { DestructionExitsConfig } from "./scene-traits/destruction-exits";
import type { StageScoreGraphConfig } from "./stage-score-graph";
import type { MaterialTransitionsConfig } from "./scene-traits/material-transitions";
import type { TerminalFieldBurnConfig } from "./scene-traits/terminal-field-burn";

export { standardGameFlow };

export type SceneTraits = {
  screen: { kind: string };
  /**
   * Stop the scenes below taking input or updates; `presentation` also holds the playfield's
   * presentation clock, so the covered board shows a frozen pose (#530).
   */
  pausesBelow: { input: boolean; update: boolean; presentation?: boolean };
  /**
   * A HUD panel this scene shows while it is in front, with its config (see
   * src/hud-panels.ts): the round panel names the stage and its next-action labels; the shop
   * exit names its button.
   */
  roundPanel: RoundPanelConfig;
  /** The deck counter; selecting it dispatches `opens` (the deck view, #175). */
  deckPanel: { opens?: string };
  /** The run's deck is listed, read-only, while this scene is in front (#175). */
  deckView: Record<never, never>;
  coinsPanel: Record<never, never>;
  shopExit: ShopExitConfig;
  /** The hand is laid out and drawn while this scene is on the stack (#183). */
  handView: Record<never, never>;
  /** What a click selects in this scene (#276), asked in order: each a registered select source. */
  selectable: { sources: readonly { source: string }[] };
  /** The discard bin (also the passives' sell target) is shown while this scene is on the stack. */
  discardBin: Record<never, never>;
  /** Plays the sound each committed fact names, for plays and discards (#755). */
  committedEventSounds: Record<never, never>;
  /**
   * The shared lower-left target presents Sell, and accepts installed passives only. `presenter`
   * names a registered bin presenter that draws it while this scene is on the stack (#1078);
   * none, the bin's own Sell label and icon.
   */
  sellBin: { presenter?: string };
  /** The pulsing outline inviting a stage's first play is shown while this scene is on the stack. */
  /**
   * Drop targets in this scene (#273): places dragged blocks can be dropped, each a registered
   * drop target kind with a priority (higher is hit-tested first). The target owns its own
   * decision and hover feedback.
   */
  dropTarget: { targets: readonly DropTargetConfig[] };
  /**
   * Drag sources in this scene (#282): things that can be picked up, each a registered drag
   * source kind. dnd-kit starts a drag where one picks something up.
   */
  dragSource: { sources: readonly DragSourceConfig[] };
  /**
   * The board's own gestures while this scene shows (#275): dragging the structure turns it, a
   * pinch zooms and a two-finger twist turns it, the wheel zooms.
   */
  boardGestures: {
    /** The sound a drag that turns the structure plays as it begins (#641). */
    turnSound: SoundEffectId;
  };
  /** The ghost cube that invites a stage's first play, and how it looks and responds. */
  firstPlayPrompt: FirstPlayPromptConfig;
  /**
   * The passive rack is shown while this scene is on the stack (#187), and its passives can be
   * picked up from the drag source it names (#277): dragged to reorder or to sell.
   */
  passiveRackView: { source: string };
  /** The shop's stock is on show, and its offers may be bought, while this scene is in front. */
  shopStock: { source: string };
  /** The stock dances to the beat and the hovered offer is emphasised (#774). */
  shopOfferPresentation: Partial<ShopOfferPresentationConfig>;
  /**
   * The blurred card attract sequence is the background while this scene is in front (#147).
   * It is cosmetic: it draws no game state and its randomness is not the session's.
   */
  attractBackground: Record<never, never>;
  /**
   * Automatic rocking pauses after a board turn, eases back in, and runs slower the heavier
   * the field (#783; doc/playfield-rocking.md). Settings override the documented defaults.
   */
  playfieldRockingController: Partial<PlayfieldRockingConfig>;
  /** Reusable, scaled music-reactive words made of letter blocks. */
  blockTitle: BlockTitleConfig;
  /** Laser guides to where a drag is guided, or a red X when it would be refused (#922). */
  dropTargetGuide: DropTargetGuideConfig;
  /**
   * The room and table are drawn while this scene is in front. The title does not compose it,
   * so no table appears there (#147); every scene played on the table does.
   */
  tableBackground: Record<never, never>;
  /** Testing only: live sliders for the attract sequence's velocity, spin and spawn rate. */
  devAttractTuning: Record<never, never>;
  /** Developer-only shop balance draft editor, mounted only by a mode composing it. */
  devShopBalanceEditor: { backTo: string };
  /** Developer tool: the object browser, every game object by category (dev9). */
  devObjectBrowser: { backTo: string };
  /**
   * Developer tool: the Alchemy Explorer (#1502; doc/alchemy-explorer.md), drawing the recipe
   * graph of a registered catalogue source, cut at `cutoff` generations when one is configured.
   */
  devAlchemyExplorer: { catalogue: string; cutoff?: number; backTo: string };
  /**
   * Developer tool: Dev Zero's single-block material audition (#1562; doc/alchemy-poker.md):
   * material, rank and suit dropdowns over the catalogue the mode's `alchemyMaterials` installs.
   */
  devMaterialAudition: { catalogue: string; cutoff: number; backTo: string };
  /** Developer tool: the block design room, auditioning letter-block materials and fonts (dev12). */
  devBlockDesigner: { backTo: string };
  /** Developer tool: the smoke and dust audition room's note (dev19, #466). */
  devEffectAudition: { hint: string };
  /** Developer tool: the contained-components rendering proof (dev15, #346). */
  devContainedProof: { backTo: string };
  /** Developer tool: the visual performance profiler (dev16, #527). */
  devProfiler: {
    backTo: string;
    /** Start the sweep on entry (#732); a manual preset turns it off. Default true. */
    autoRun?: boolean;
    /** Registered result sinks that receive each sweep's record, by name. */
    sinks?: readonly string[];
    /** The sweep's counts, frames, warm-up, seed and per-case timeout; the standard by default. */
    counts?: readonly number[];
    frames?: number;
    warmupFrames?: number;
    seed?: number;
    timeoutMs?: number;
    /** Sweep under reduced motion, as its own recorded configuration (#974). Default false. */
    reducedMotion?: boolean;
    /**
     * The catalogs a complete run must cover (#710): each names its provider, a registered
     * profiling coverage family. A missing provider is reported, never treated as covered.
     */
    catalogs: readonly string[];
  };
  /** Developer tool: switch a fixed crystal collection between optics backends (dev17, #524). */
  devCrystalComparison: DevCrystalComparisonConfig;
  /** Developer tool: tunable flame previews side by side (dev21, #1025). */
  devFlameBench: DevFlameBenchConfig;
  /**
   * Developer tool: the menu block audition room (dev13, #303). Each item becomes a word cube
   * made by the real creator; activating one shows its action rather than running it.
   */
  devWordCubeRoom: { backTo: string; items: readonly MenuBlockItem[] };
  /**
   * The game's dialogs as rows of word cubes, one trait each (#347): what each says and its
   * buttons. A scene composing one hands it to the `dialogs` service, which shows it; for now
   * only the dialog room (dev14) does.
   */
  titleMenuDialog: DialogConfig;
  newGameDialog: DialogConfig;
  pauseDialog: DialogConfig;
  /** Settings' Back, a block menu on its readable panel (#530). */
  settingsDialog: DialogConfig;
  stageWonDialog: DialogConfig;
  gameOverDialog: DialogConfig;
  /**
   * Developer tool: the dialog room (dev14). It cycles through the dialogs the scene composes,
   * each a row of word cubes on springs (`springAnchor`), kicked on the beat.
   */
  devDialogRoom: DevDialogRoomConfig;
  /** Developer tool: a live panel of drag-and-drop state and input decisions (dev10). */
  devDropInspector: DevDropInspectorConfig;
  /** Developer tool: live trial measurements (#904); composed by the trial room (#905). */
  devTrialReadouts: DevTrialReadoutsConfig;
  /** Developer tool: trial selection and schema-driven settings (#903); composed by #905. */
  devBenchPanel: DevBenchPanelConfig;
  /**
   * Record interaction events and the game's callbacks while the scene shows, with a button that
   * copies the last 30 seconds of them with timestamps (dev10 for now; any mode can compose it).
   */
  actionHistory: ActionHistoryConfig;
  /** The HUD wears this registered style (src/hud-styles.ts) while the scene is on the stack. */
  hudStyle: HudStyleConfig;
  /** Testing only: a selector that switches the HUD between these styles (#121). */
  devHudStyleAudition: DevHudStyleAuditionConfig;
  /** Testing only: double-click a block to destroy it with this cause. */
  devManualBlockDestroyer: { cause: DestroyCause };
  /**
   * A menu of items shown while this scene is in front. Choosing one dispatches its `id` as a
   * named action; `when` names a menu condition (src/scene-behaviours.ts) the item needs.
   */
  /** A menu screen's overlay and heading; its choices come from a dialog trait (#530). */
  menu: { label: string };
  /**
   * The game over screen is shown while this scene is in front: the run's totals, and one
   * button per item, each dispatching its id as a named action (#90).
   */
  /**
   * A result screen (doc/result-menus.md): a registered information provider, and the dialog of
   * choices shown below it once the named completion has settled (#949).
   */
  resultMenu: {
    information: string;
    showAfter: string;
    dialog: DialogConfig;
    /**
     * The registered action-host layout and caption outlet it composes (#1074;
     * doc/result-menus.md): independent references the generic result host resolves.
     */
    actionHost?: string;
    caption?: string;
  };
  /**
   * Entering this scene runs a music cue: an ordered list of registered music operations naming
   * plan entries and slots (#758; src/audio/music-controller.ts).
   */
  musicCue: { operations: readonly MusicOperation[] };
  /**
   * Entering this scene resumes the table's music through its configured operations, as the
   * mode plays it (a quiet mode stays wound down).
   */
  musicResume: { operations: readonly MusicOperation[] };
  /**
   * Entering this play scene runs its music operations: the stage plan's fresh random vibe, or
   * the boss plan's loop (#92, #758). Quiet modes keep their stages silent.
   */
  musicTrack: { operations: readonly MusicOperation[] };
  /** Entering this scene plays a sound: a stage's start, the shop opening (#93). */
  enterSound: { sfx: SoundEffectId };
  /** A committed material transition's sound, scheduled on the shared scheduler (#539). */
  materialChangeSounds: Record<never, never>;
  /** A committed material transition is seen: the old look dissolves into the new (#1167). */
  materialTransitions: MaterialTransitionsConfig;
  /** Removed table blocks play their exits while this scene is on the stack (#1173). */
  destructionExits: DestructionExitsConfig;
  /** A decided loss burns the terminal playfield, holding Game Over to its gate (#946). */
  terminalFieldBurn: TerminalFieldBurnConfig;
  /**
   * The stage's score graph, hung in the room at its configured transform while this scene is on
   * the stack (#1064; doc/line-goes-up.md).
   */
  stageScoreGraph: StageScoreGraphConfig;
  /**
   * A stage's outcome cue (#881; doc/outcome-presentation.md, "Two distinct result cues"):
   * played once the deciding action's required sequence finishes, before the result scene.
   */
  outcomeCues: { won: SoundEffectId; lost: SoundEffectId };
  /** Leaving this scene plays a sound: the title or settings screen closing. */
  exitSound: { sfx: SoundEffectId };
  /** Presents the committed `shop.left` receipt (#880): its burn and cues. */
  shopExitResponse: { burnSound: SoundEffectId; leaveSound: SoundEffectId };
  /** Entering the shop runs its camera entrance, unless motion is reduced (#93). */
  shopEntrance: Record<never, never>;
  /**
   * The title screen is shown while this scene is in front: its panel, and its items whose
   * conditions hold (Continue needs a save). Choosing an item dispatches its action.
   */
  titleScreen: Record<never, never>;
  /**
   * Small text lines in the corner of the panel: the build version and links out to the
   * project. The scene shows them while it is in front.
   */
  panelFooter: { links: readonly PanelLink[] };
  /** The Settings panel is shown while this scene is in front. */
  settingsPanel: Record<never, never>;
  /** The music is filtered while this scene is in front (low-pass muffles, high-pass thins). */
  musicFilter: { kind: MusicFilter };
  /** Pressing `key` dispatches the named action, with the sound a button for it would play. */
  keyAction: { key: string; action: string; sfx?: SoundEffectId };
  /** A run is being played while this scene is on the stack (the `inRun` menu condition). */
  runInPlay: Record<never, never>;
};

/**
 * One menu item: its action id, its label, an optional condition it needs, and the sound
 * choosing it plays (`ui.click` when left out).
 */
export type MenuItem = {
  id: string;
  label: string;
  when?: MenuCondition;
  sfx?: SoundEffectId;
  /**
   * Shown but disabled unless this condition holds, with `disabledHint` explaining why (on hover
   * and to screen readers); choosing it while disabled plays the denied sound (#10, #148).
   */
  enabledWhen?: MenuCondition;
  disabledHint?: string;
};

/**
 * A link shown in a panel's footer. `href` is the destination; a link without one shows the
 * build version, which is data rather than a destination.
 */
// The project's links live in their own small module, shared with the website (#1406).
export { projectHome, projectLinks, type PanelLink } from "./project-links";
import { projectLinks, type PanelLink } from "./project-links";
/** A condition a menu item can require; its test lives in the menu traits' registry. */
export type MenuCondition = "inRun" | "hasSave";
export type ModeScene = Scene<SceneTraits>;
export type ModeMusicStyle = "quiet" | "ordinary";

/** What a fresh page load does in a mode (see ModeTraits.onLoad). */
export type OnLoad = "title" | "newRun" | "resume" | "scene";

/** A shared scene definition: a name and the traits every mode's copy of it composes. */
export type SceneDefinition = {
  readonly name: string;
  readonly traits: Partial<SceneTraits>;
};

/** Escape opens the pause menu from the title and from play (#87). */
const escapeOpensPause: Partial<SceneTraits> = {
  keyAction: { key: "Escape", action: "openPause", sfx: "ui.click" },
};

/** What every play scene shows and allows: the round and deck panels, and field placement. */
/** The title's music: a title track, kept if one is already playing (#758). */
const titleMusic: SceneTraits["musicCue"] = {
  operations: [{ op: "selectTrack", config: { plan: "title" } }],
};

const playSceneTraits: Partial<SceneTraits> = {
  tableBackground: {},
  // The bin takes discards dropped on it; asked before the grid, since it sits over the table.
  dropTarget: {
    targets: [
      { target: "discard", priority: 10 },
      // The grid takes plays (#274): a single block, a selected group's line, the first play.
      { target: "grid", priority: 0 },
      // The hand takes a single block back to reorder it (#276), where nothing else does.
      { target: "hand", priority: -10 },
    ],
  },
  // Hand blocks can be picked up and dragged to play, discard or reorder them.
  dragSource: { sources: [{ source: "hand" }] },
  // The board can be turned and zoomed; turning it by drag has its own sound (#641).
  boardGestures: { turnSound: "view.rotate" },
  firstPlayPrompt: {
    colour: 0x65f4dd,
    // A steady glow: the laser edges and the dance give it life, so it never flashes.
    glow: 0.8,
    armed: { beatSeconds: 0.52, scale: [1.04, 1.09], opacity: [0.3, 0.42] },
    // The first dancer (#256): a raised-cosine swell peaking on each bar's downbeat and flat
    // for the rest of the bar, as the block title bounces.
    dance: { cycle: "bar", shape: "sine", offset: 0, swell: 0.12, window: 0.2 },
    release: { seconds: 0.55, growth: 0.6 },
  },
  handView: {},
  // A click selects a hand block, or else a table block.
  selectable: { sources: [{ source: "hand" }, { source: "field" }] },
  discardBin: {},
  committedEventSounds: {},
  // What a card becomes is heard as it changes (#539).
  materialChangeSounds: {},
  // ...and seen, in its action's phase: its old look dissolves into the new one over 7.5 units
  // (0.5 s; reduced motion 1.8 units; #1167).
  materialTransitions: { handler: "perlinDissolve", durationUnits: 7.5, reducedDurationUnits: 1.8 },
  // A destroyed table block plays its own exit (#1173; doc/triggered-presentation.md).
  destructionExits: {},
  // A lost stage's table burns in a cosmetic order once its deciding play has finished; the
  // music winds down as it starts, and Game Over shows at 80% (doc/loss-field-burn.md, #946).
  terminalFieldBurn: { lost: { music: [{ op: "windDown" }] } },
  // The stage's score graph (#1064): framed on the back wall, upper right of centre, behind the
  // table and fixed in the room, so the camera sees it in perspective and the cards can pass in
  // front of it. Chosen so it stays wholly on screen with the play camera both wide and portrait
  // (projected: x 0.03–0.31, y 0.56–0.88 at 1512×792; x 0.11–0.86, y 0.38–0.60 at 390×844).
  // A reversible starting transform (doc/line-goes-up.md).
  stageScoreGraph: {
    picture: {
      size: { width: 3.4, height: 2.1 },
      position: [2.2, 1.0, -10],
      rotation: [0, -0.12, 0],
    },
    // On a lost stage the left nail goes, it swings from the right, then falls (#1065).
    release: { first: "left", pivot: "right", swingUnits: 6, fallUnits: 8 },
    // As it lands out of sight, its glass smashes, 3 units on (#1080).
    impactSound: { sound: "round.picture_smash", delayUnits: 3 },
  },
  // The stage's outcome cues, once its deciding sequence has finished (#881).
  outcomeCues: { won: "round.cleared", lost: "round.failed" },
  // Rocking waits a second after a turn, eases in over a second, and slows as the field gets
  // heavier: rate 1 at 5 kg, at most 1.5 (doc/playfield-rocking.md defaults).
  playfieldRockingController: {},
  deckPanel: { opens: "openDeck" },
  runInPlay: {},
  ...escapeOpensPause,
};

/** A lost stage can be ended from the HUD; a won one moves on from its Stage Won pop-up. */
const stageActions: RoundPanelConfig["actions"] = { lost: "End game" };

/** One menu item auditioned as a word cube (#303): its label, action and state. */
export type MenuBlockItem = {
  label: string;
  action: string;
  enabled?: boolean;
  /** What choosing it does: shown on hover, focus or a long-press (its inspectable trait). */
  description?: string;
  /** Why it is unavailable, shown with the description while it is disabled (#462). */
  disabledReason?: string;
  /** Available only while this registered condition holds, checked as the menu shows (#529). */
  enabledWhen?: MenuCondition;
  /** Shown only while this registered condition holds, checked as the menu shows (#530). */
  when?: MenuCondition;
  /**
   * The sound choosing it plays; omitted, a click (#949). Null when the action it forwards
   * already plays its own (#780).
   */
  sfx?: SoundEffectId | null;
  /** Ambient three-axis precession for its cube (#1075), with any setting overrides. */
  precession?: Partial<{
    rest: [number, number, number];
    amplitude: [number, number, number];
    periodUnits: [number, number, number];
    phase: [number, number, number];
  }>;
  /** The material its cube is written in; omitted, one is chosen (#780). */
  material?: BlockMaterial;
};

/** A dialog: its heading and its buttons, shown side by side. */
export type DialogConfig = {
  title: string;
  items: readonly MenuBlockItem[];
  /** A line shown above the choices (a warning), read out as it appears. */
  message?: string;
  /** The choice keyboard focus starts on; otherwise the first available one. */
  focus?: string;
  /** How the dialog is presented (doc/foreground-menus.md); omitted, a readable panel. */
  presentation?: DialogPresentation;
};

/**
 * A dialog's presentation (#628): `panel: "none"` floats its cubes in the foreground over the
 * visible scene with no rectangle behind them; `sizing` draws them at a reference profile's
 * apparent size rather than fitting the camera to however many choices there are.
 */
export type DialogPresentation = {
  panel: "none" | "readable";
  sizing?: ReferenceSizingProfile;
  /**
   * Where its inspection caption shows (#1074): under its own cubes (`local`, the default) or
   * in the screen's caption outlet (`outlet`), one visible caption either way.
   */
  caption?: "local" | "outlet";
};

/** Title and confirmation choices: panel-free, at the menu-block audition room's cube size. */
const foregroundPresentation: DialogPresentation = {
  panel: "none",
  sizing: auditionSizingProfile,
};

/** How the game's block menus move: their springs and beat kick (#529), shared with dev14. */
export const blockMenuMotion = {
  spring: { stiffness: 70, damping: 5, restJitter: 0.04, tiltJitter: 2 },
  beat: { cycle: "beat", kick: 0.7, stagger: 0.08 },
} satisfies Pick<DevDialogRoomConfig, "spring" | "beat">;

export type DevCrystalComparisonConfig = {
  backTo: string;
  /** The material whose blocks are compared. */
  material: string;
  /** The registered optics backends offered, first shown first (src/visual/optics-backends.ts). */
  backends: readonly string[];
  /** Blocks in the collection to start with. */
  count: number;
  /** The collection's seed: the same cards and orientations whichever backend is shown. */
  seed: number;
};

export type DevFlameBenchConfig = {
  backTo: string;
  /** The materials shown side by side, first on the left; each needs tunable contents. */
  previews: readonly string[];
  /** The standard-deck card every preview wears, so only the material differs. */
  card: number;
};

export type DevDialogRoomConfig = {
  backTo: string;
  /** Seconds each dialog shows before the next. */
  seconds: number;
  /** The springs' tuning and messiness (src/traits/spring-anchor.ts). */
  spring: Partial<SpringAnchorSettings>;
  /** The beat kick: a registered dance cycle, how hard, and beats between neighbours. */
  beat: { cycle: string; kick: number; stagger: number };
};

/** The game's dialogs, as data (#347). The dialog room shows them; the menus will follow. */
export const gameDialogs = {
  titleMenu: {
    title: "Poker Blocks",
    presentation: foregroundPresentation,
    items: [
      {
        label: "Continue",
        action: "continue",
        enabledWhen: "hasSave",
        description: "Carry on with your saved game.",
        disabledReason: "There is no saved game to continue.",
      },
      { label: "New game", action: "new", description: "Start a new run from the first stage." },
      {
        label: "Settings",
        action: "openSettings",
        description: "Change sound, music and other settings.",
      },
    ],
  },
  newGame: {
    title: "Start a new game? The game in progress will be lost.",
    presentation: foregroundPresentation,
    message: "Start a new game? The game in progress will be lost.",
    // Focus starts on the non-destructive choice, so a held or repeated Enter cannot overwrite
    // the save (#10).
    focus: "cancelNewGame",
    items: [
      {
        label: "Start",
        action: "confirmNewGame",
        description: "Lose the game in progress and start a new one.",
      },
      { label: "Cancel", action: "cancelNewGame", description: "Keep the game in progress." },
    ],
  },
  pause: {
    title: "Paused",
    // Floating over the frozen game with no panel, at the title's readable cube size.
    presentation: foregroundPresentation,
    items: [
      { label: "Resume", action: "resume", description: "Go back to the game." },
      {
        label: "Settings",
        action: "openSettings",
        description: "Change sound, music and other settings.",
      },
      {
        label: "Quit",
        action: "quitToTitle",
        when: "inRun",
        description: "Go to the title screen. Your game is saved.",
      },
    ],
  },
  settings: {
    title: "Settings",
    presentation: { panel: "readable" },
    items: [{ label: "Back", action: "back", description: "Close Settings." }],
  },
  stageWon: {
    title: "Stage won",
    items: [
      {
        label: "Visit shop",
        action: "leaveStage",
        description: "Collect your winnings and go to the shop.",
        // It gently turns about all three axes, showing its depth (#1057, #1075).
        precession: {},
      },
    ],
  },
  gameOver: {
    title: "Game over",
    // Below the run's stats on the result screen's readable panel (doc/result-menus.md).
    presentation: { panel: "readable" },
    focus: "newRun",
    items: [
      { label: "New run", action: "newRun", description: "Start a new run from the first stage." },
      {
        label: "Main menu",
        action: "quitToTitle",
        sfx: "ui.back",
        description: "Go to the title screen.",
      },
    ],
  },
} satisfies Record<string, DialogConfig>;

/** The pause menu: the same menu from the title and from play (#87). */
const pauseMenu: SceneTraits["menu"] = { label: "Paused" };

/**
 * The game's block title, on the title and pause menus, as tuned in dev7: a 6 s precession,
 * the two words 67° apart in it, no tilt on the beat, and one quick raised-cosine bump each
 * bar (a fifth of the bar long) around the downbeat.
 */
const titleBlocks: BlockTitleConfig = {
  text: "Poker Blocks",
  scale: 0.85,
  precession: { seconds: 6, angle: 8.5, phaseDegrees: 67 },
  dance: {
    bounceCycle: "bar",
    bounceShape: "sine",
    bounceWindow: 0.2,
    bounceAttack: 0.2,
    bounce: 0.034,
    bounceTimeSpread: 0.03,
    bounceAngleSpread: 5.5,
    restAngleSpread: 0.8,
    tilt: 0,
  },
};

/**
 * The scene definitions every mode composes by reference (see doc/game-architecture.md,
 * "Scene definitions"). A scene is configured here once; a mode adds traits to the scenes it
 * names, and never keeps its own copy of the catalogue.
 */
export const sceneDefinitions = [
  {
    name: "title",
    traits: {
      titleScreen: {},
      // After `titleScreen`, so the panel the choices sit in is already showing (#529).
      titleMenuDialog: gameDialogs.titleMenu,
      blockTitle: titleBlocks,
      // After `titleScreen`, so the panel is already showing when the footer is added to it.
      panelFooter: { links: projectLinks },
      attractBackground: {},
      musicCue: titleMusic,
      enterSound: { sfx: "ui.title.enter" },
      exitSound: { sfx: "ui.title.exit" },
      ...escapeOpensPause,
    },
  },
  {
    // The new-game confirmation over the title (#529): its own scene, opened only when starting
    // again would replace a saved run.
    name: "confirm-new-game",
    traits: {
      newGameDialog: gameDialogs.newGame,
      // Escape cancels; as the top scene's key action it never reaches the title underneath.
      keyAction: { key: "Escape", action: "cancelNewGame", sfx: "ui.back" },
    },
  },
  {
    name: "pause",
    traits: {
      tableBackground: {},
      menu: pauseMenu,
      // After `menu`, so its screen is showing when the choices are drawn into it.
      pauseDialog: gameDialogs.pause,
      blockTitle: titleBlocks,
      panelFooter: { links: projectLinks },
      pausesBelow: { input: true, update: true, presentation: true },
      musicFilter: { kind: "lowpass" },
      keyAction: { key: "Escape", action: "resume", sfx: "ui.back" },
    },
  },
  {
    // The in-run deck view (#175), pushed over play from the deck counter.
    name: "deck",
    traits: {
      tableBackground: {},
      deckView: {},
      enterSound: { sfx: "ui.click" },
      pausesBelow: { input: true, update: true },
      keyAction: { key: "Escape", action: "back", sfx: "ui.back" },
    },
  },
  {
    name: "settings",
    traits: {
      tableBackground: {},
      settingsPanel: {},
      // After `settingsPanel`, so Back is drawn on the panel that is showing.
      settingsDialog: gameDialogs.settings,
      pausesBelow: { input: true, update: true },
      musicFilter: { kind: "highpass" },
      enterSound: { sfx: "ui.settings.enter" },
      // Leaving plays `ui.settings.exit`, so Escape and Back add no sound of their own.
      exitSound: { sfx: "ui.settings.exit" },
      keyAction: { key: "Escape", action: "back" },
    },
  },
  ...(import.meta.env.DEV
    ? ([
        { name: "balance-editor", traits: {} },
        { name: "object-browser", traits: {} },
        { name: "alchemy-explorer", traits: {} },
        { name: "material-audition", traits: {} },
        { name: "block-designer", traits: {} },
        { name: "contained-proof", traits: {} },
        { name: "profiler", traits: {} },
        { name: "crystal-comparison", traits: {} },
        { name: "flame-bench", traits: {} },
        { name: "menu-blocks", traits: {} },
        { name: "dialogs", traits: {} },
        {
          // The block title over the flying-block background, nothing else (#295): an audition.
          name: "title-audition",
          traits: {
            attractBackground: {},
            blockTitle: { text: "Poker Blocks", scale: 1 },
            musicCue: titleMusic,
          },
        },
      ] as const)
    : []),
  {
    name: "stage-1",
    traits: {
      ...playSceneTraits,
      roundPanel: { stage: "STAGE 1", actions: stageActions },
      musicTrack: { operations: [{ op: "selectTrack", config: { plan: "stage" } }] },
    },
  },
  {
    name: "stage-2",
    traits: {
      ...playSceneTraits,
      roundPanel: { stage: "STAGE 2", actions: stageActions },
      musicTrack: { operations: [{ op: "selectTrack", config: { plan: "stage" } }] },
    },
  },
  {
    name: "boss",
    traits: {
      ...playSceneTraits,
      roundPanel: { stage: "BOSS STAGE", actions: stageActions },
      musicTrack: { operations: [{ op: "selectTrack", config: { plan: "boss" } }] },
    },
  },
  {
    name: "shop",
    traits: {
      tableBackground: {},
      // The shop keeps the hand in view; its own drop targets handle purchases and sales.
      handView: {},
      selectable: { sources: [{ source: "hand" }, { source: "field" }] },
      // The shop's Sell target is a steel control block with a dustbin motif (#1078).
      sellBin: { presenter: "controlBlock" },
      coinsPanel: {},
      // A fixed paper word cube in the shop control row after Buy and Sell, not stock (#780, #1335;
      // doc/shop-continue-block.md).
      shopExit: {
        label: "Continue",
        presentation: {
          presenter: "wordCube",
          config: { material: "paper", description: "Leave the shop for the next stage." },
        },
      },
      shopStock: { source: "shop" },
      // Items can change a card's material here too: its transition is heard (#539).
      materialChangeSounds: {},
      // Leaving presents its committed receipt (#880): the stock that left burns, with its cue
      // as the burn starts (only if any left) and the leave cue once it is done.
      shopExitResponse: { burnSound: "shop.stock.burn", leaveSound: "shop.leave" },
      // Stock dances a bar-long bob/tilt, rippling a quarter beat per offer (#774).
      shopOfferPresentation: { cycle: "bar", phaseStep: 0.25, bob: 0.03, tiltDegrees: 4 },
      // Laser guide to the dragged offer's preferred target, or a red X when it can't be
      // bought (#924; doc/presentation-contracts.md, "Laser target-guide controller").
      dropTargetGuide: {
        provider: "shopOffers",
        // One beam scale for every target, so the small BUY box's beams match the rack's.
        accept: { shape: "rectangle", colour: 0x65f4dd, beamScale: 400 },
        refuse: { shape: "cross", colour: 0xff3344, beamScale: 400 },
      },
      // The deck counter opens the run's card inventory from the shop too (#472).
      deckPanel: { opens: "openDeck" },
      runInPlay: {},
      enterSound: { sfx: "shop.open" },
      shopEntrance: {},
      // A shop entered from the title (Continue) brings the table's music back.
      // The table's remembered track, or a fresh one from the stage plan if none is remembered.
      musicResume: {
        operations: [{ op: "resumeTrack", config: { slot: "tableMusic", plan: "stage" } }],
      },
      ...escapeOpensPause,
    },
  },
  {
    name: "stage-won",
    traits: {
      tableBackground: {},
      // Its own entrance cue, separate from the stage's cleared cue (#881).
      enterSound: { sfx: "result.stage_won.enter" },
      // The reward ledger, then Visit shop below it once every row has counted in (#951).
      resultMenu: {
        information: "stageReward",
        showAfter: "ledgerFinished",
        dialog: gameDialogs.stageWon,
        // Visit shop stands on its own below the ledger, its caption at the viewport bottom.
        actionHost: "besidePanel",
        caption: "viewportBottom",
      },
      pausesBelow: { input: true, update: true },
    },
  },
  {
    name: "game-over",
    traits: {
      tableBackground: {},
      // Game Over keeps run.lost, now as its entrance cue (#881).
      enterSound: { sfx: "run.lost" },
      // The run's stats, then New run and Main menu below them once they are written (#949).
      resultMenu: {
        information: "runStats",
        showAfter: "statsReady",
        dialog: gameDialogs.gameOver,
      },
      musicCue: { operations: [{ op: "windDown" }] },
    },
  },
] as const satisfies readonly SceneDefinition[];

export type SceneName = (typeof sceneDefinitions)[number]["name"];
export const sceneNames: readonly SceneName[] = sceneDefinitions.map(({ name }) => name);

/** The scenes a run is played in, which a mode may give extra traits as a group. */
export const playScenes: readonly SceneName[] = ["stage-1", "stage-2", "boss"];

/** Traits a mode adds to some of the shared scenes. */
export type SceneAdditions = {
  readonly scenes: readonly SceneName[];
  readonly traits: Partial<SceneTraits>;
};

/** A mode with a passive rack shows it in play and in the shop, never on the title (#187). */
const rackScenes: SceneAdditions = {
  scenes: [...playScenes, "shop"],
  traits: { passiveRackView: { source: "rack" } },
};

/**
 * A mode's scenes: every shared definition, under the mode's own scene ids, with each scene's
 * `screen` trait first and then its definition's traits, plus any traits the mode adds to it.
 */
export function composeScenes(
  modeId: string,
  additions: readonly SceneAdditions[] = [],
): readonly ModeScene[] {
  return sceneDefinitions.map(({ name, traits }) => ({
    id: modeSceneId(modeId, name),
    traits: Object.assign(
      { screen: { kind: name } },
      traits,
      ...additions.filter(({ scenes }) => scenes.includes(name)).map((added) => added.traits),
    ),
  }));
}

/**
 * A scene's id: `<mode id>/<scene name>`. Modes share one scene manager, so the mode is part of
 * the id; a save records only the scene name, because its save key already names the mode.
 */
export function modeSceneId(modeId: string, scene: SceneName): string {
  return `${modeId}/${scene}`;
}

/** The passive rack: shown in modes that compose it, holding at most `capacity` passives. */
export type PassiveRackTrait = {
  /** How many passives the rack can hold. */
  capacity: number;
  /** Passives dealt at random into the rack when a run starts (0 by default). */
  startWith?: number;
};

/** The default rack: capacity for five passives, starting empty. */
export const defaultPassiveRack: PassiveRackTrait = { capacity: 5 };

/**
 * How many offers a shop holds: a number from `minOffers` to `maxOffers`, drawn each visit
 * (#145). What it actually stocks is game-run state, chosen by run setup.
 */
export type ShopTrait = {
  minOffers: number;
  maxOffers: number;
  /** Minimum offers of each kind, when eligible. Omitted legacy configs use one each. */
  guaranteedPassives?: number;
  guaranteedCards?: number;
  /**
   * Dedicated item offers (transmogrifiers #388, the Nothingifier #156), drawn from one shared
   * pool, on top of the ordinary ones. The shop holds at most
   * nine offers, so the ordinary draw shrinks to make room when it must. Omitted: one.
   */
  itemSlots?: number;
};
export const defaultShop: ShopTrait = {
  minOffers: 5,
  maxOffers: 9,
  guaranteedPassives: 1,
  guaranteedCards: 1,
  itemSlots: 1,
};

export type ModeTraits = {
  /** Save slot used by runs in this mode. */
  save: { key: string };
  passiveRack?: PassiveRackTrait;
  shop?: ShopTrait;
  /**
   * Listed by the developer console under this name (`reset dev2`), and linked by it in
   * the URL (`?mode=dev2`). Modes without it are not listed.
   */
  console?: {
    name: string;
    /** The room's number in the developer room index (`/dev.html`, #1564). */
    room: number;
    /** One short sentence on what the room is for, shown by the index. */
    description: string;
  };
  /** A fresh run is started on load when this URL parameter is "true"; it is then removed. */
  restartable?: { param: string };
  /**
   * Alchemy Poker's materials (#1534; doc/alchemy-poker.md, "Prototype playfield materials and
   * card faces"): installed from this catalogue before the mode opens (src/mode-preparations.ts),
   * with their recipes registered for `alchemyRecipes` and their materials as a material pool.
   */
  alchemyMaterials?: AlchemyMaterialsTrait;
  /**
   * Alchemy recipes (#1563; doc/alchemy-poker.md, "Recipes are their own mode trait"): the
   * recipe controller first on the playfield, naming the recipes the `alchemyMaterials`
   * preparation registered for this catalogue. A mode that installs materials without it
   * resolves no recipes.
   */
  alchemyRecipes?: { catalogue: string };
  /**
   * The grants a won stage pays, replacing the demo rules' Present (#651) for this mode's runs
   * (src/mode-trait-rules.ts). An empty list pays none: the Alchemy prototype keeps Present rules
   * out of its first slice (#1534; doc/alchemy-poker.md, "Shop, money and Presents").
   */
  stageWonGrants?: readonly StageGrant[];
  /**
   * What a fresh page load does: show the `title` screen, deal a `newRun`, or `resume` the
   * mode's saved run when it has one. Configuration, not a flag: `onLoadHandlers` in
   * src/game-run-controller.ts dispatches it through a table, so no code asks which mode it is.
   */
  onLoad: OnLoad;
  /** The music this mode plays, through the behaviour in src/mode-music.ts. */
  music: { style: ModeMusicStyle };
};

export type GameMode = {
  id: string;
  /** The scenes this mode can enter without reloading the page. */
  scenes: readonly ModeScene[];
  /**
   * The scene a fresh page opens on. `title` shows the title screen; any other scene starts
   * play straight away.
   */
  startScene: SceneName;
  /** Outcome-keyed scene transitions; scene names are never inferred from run phases. */
  flow: GameFlow<RunFlowOutcome, SceneName>;
  /** Menu navigation: each navigation action's stack operation (open a menu, go back). */
  navigation: GameFlow<NavigationAction, SceneName>;
  /** Other names that open this mode (old links). */
  aliases?: readonly string[];
  /** Ordered steps applied when a new game run is created; never applied on Continue. */
  runSetup: readonly RunSetupStep[];
  traits: ModeTraits;
};

/** The menu actions that only move between scenes; the flow data says how. */
export type NavigationAction =
  | "openPause"
  | "openSettings"
  | "openDeck"
  | "openNewGameConfirm"
  | "cancelNewGame"
  | "back"
  | "resume";

/** Shared default navigation: menus push over what is in front and pop back to it. */
export const standardNavigation: GameFlow<NavigationAction, SceneName> = {
  openPause: { operation: "push", scene: "pause" },
  openSettings: { operation: "push", scene: "settings" },
  openDeck: { operation: "push", scene: "deck" },
  openNewGameConfirm: { operation: "push", scene: "confirm-new-game" },
  cancelNewGame: { operation: "pop" },
  back: { operation: "pop" },
  resume: { operation: "pop" },
};

export const gameModeRegistry = new Registry<GameMode>("game mode");

/**
 * The trial room's seeded scenarios (#905): the same mixed-material deck and opening hand, with
 * one provisional trial passive each, or none for the baseline. Plain configuration for the
 * bench panel; the passives' parameters are edited per instance there.
 */
const trialScenario = (label: string, definitionIds: readonly string[]): BenchScenario => ({
  label,
  scenario: {
    version: scenarioVersion,
    seed: 20,
    steps: [
      {
        capability: "devDeck",
        config: {
          steps: [
            { operation: "standardTemplates" },
            { operation: "assignBalanced", config: { pool: "gameplay" } },
            { operation: "shuffle" },
          ],
        },
      },
      { capability: "devHand", config: { indices: [0, 1, 2, 3, 4, 5, 6, 7] } },
      {
        capability: "devPassives",
        config: { passives: definitionIds.map((definitionId) => ({ definitionId })) },
      },
    ],
  },
});
/**
 * The real-trigger fixture's table (#1177), by build index: a lone countdown detonator off on its
 * own; a countdown detonator with a chain detonator behind it; wood, paper and ice neighbours to
 * destroy; steel and gold neighbours that resist. The rest of the deck is paper.
 */
const triggerFixtureScenario: ScenarioDefinition = {
  version: scenarioVersion,
  seed: 22,
  steps: [
    {
      capability: "devDeck",
      config: {
        steps: [
          { operation: "standardTemplates" },
          { operation: "assignUniform", config: { material: "paper" } },
          {
            operation: "assignAt",
            config: {
              assignments: [
                { index: 0, material: "devDetonator" },
                { index: 1, material: "devDetonator" },
                { index: 2, material: "devChainDetonator" },
                { index: 3, material: "wood" },
                { index: 5, material: "steel" },
                { index: 6, material: "gold" },
                { index: 7, material: "ice" },
              ],
            },
          },
        ],
      },
    },
    {
      capability: "devFieldPattern",
      config: {
        allowDisconnected: true,
        placements: [
          { index: 0, cell: { x: 5, y: 0, z: 0 } },
          { index: 1, cell: { x: 0, y: 0, z: 0 } },
          { index: 2, cell: { x: 0, y: 0, z: -1 } },
          { index: 3, cell: { x: 1, y: 0, z: 0 } },
          { index: 4, cell: { x: -1, y: 0, z: 0 } },
          { index: 5, cell: { x: 0, y: 1, z: 0 } },
          { index: 6, cell: { x: 0, y: 0, z: 1 } },
          { index: 7, cell: { x: 0, y: 0, z: -2 } },
        ],
      },
    },
    { capability: "devHand", config: { indices: [10, 11, 12, 13, 14, 15, 16, 17] } },
  ],
};

const trialBenchScenarios: readonly BenchScenario[] = [
  trialScenario("Baseline (no trial)", []),
  trialScenario("Dense packing", ["trial-dense-packing"]),
  trialScenario("Sparse packing", ["trial-sparse-packing"]),
  trialScenario("Heavy (mean mass)", ["trial-heavy-mean-mass"]),
  trialScenario("Light (mean mass)", ["trial-light-mean-mass"]),
  trialScenario("Material diversity", ["trial-material-diversity"]),
  trialScenario("In the Loop", ["trial-in-the-loop"]),
  trialScenario("Could It Be Magic Now?", ["trial-could-it-be-magic-now"]),
];

/**
 * The Alchemy prototype's materials (#1534; doc/alchemy-poker.md, "Prototype playfield materials
 * and card faces"): the local normalized catalogue through the initial generation limit, every
 * material composed from one neutral playfield configuration. Shared by the playable prototype
 * and Dev Zero's audition, so both show the same materials.
 */
const alchemyPrototypeMaterials: AlchemyMaterialsTrait = {
  catalogue: "normalized",
  cutoff: defaultGenerationCutoff,
  playfield: {
    mass: {
      effective: 1,
      rationale: "Neutral prototype mass shared by every Alchemy material (#1565).",
    },
    acoustics: { character: "plain card", hardness: 3, attach: "material.attach.wood" },
    transitionSound: "material.attach.wood",
    appearanceOf: "paper",
  },
};

const gameModes: GameMode[] = [
  {
    id: "game",
    scenes: composeScenes("game", [rackScenes]),
    startScene: "title",
    flow: standardGameFlow,
    navigation: standardNavigation,
    runSetup: [],
    // The real game has the passive rack, starting empty (passives come from the shop).
    traits: {
      onLoad: "title",
      save: { key: saveKey },
      passiveRack: { ...defaultPassiveRack },
      shop: { ...defaultShop },
      music: { style: "ordinary" },
    },
  },
  // Dev Zero (#1562; doc/alchemy-poker.md, "Dev Zero: single-block material audition"): one
  // turning block of a chosen Alchemy material, rank and suit. Development only, like its room.
  ...(import.meta.env.DEV
    ? [
        {
          id: "dev0",
          scenes: composeScenes("dev0", [
            {
              scenes: ["material-audition"],
              traits: {
                devMaterialAudition: {
                  catalogue: alchemyPrototypeMaterials.catalogue,
                  cutoff: alchemyPrototypeMaterials.cutoff,
                  backTo: "game",
                },
              },
            },
          ]),
          startScene: "material-audition",
          flow: standardGameFlow,
          navigation: standardNavigation,
          aliases: ["dev"],
          runSetup: [],
          traits: {
            onLoad: "scene",
            save: { key: "poker-blocks.dev-run" },
            console: {
              name: "dev0",
              room: 0,
              description:
                "Material audition: one turning block of a chosen Alchemy material, rank and suit.",
            },
            music: { style: "quiet" },
            alchemyMaterials: alchemyPrototypeMaterials,
          },
        } satisfies GameMode,
      ]
    : []),
  // Dev One (#1563; doc/alchemy-poker.md, "Dev One: shuffled-material playfield preview"): one
  // card per installed Alchemy material, shuffled from the run's seed and dealt once onto the
  // real playfield, unscored and never won or lost. Development only, like its materials.
  ...(import.meta.env.DEV
    ? [
        {
          id: "dev1",
          scenes: composeScenes("dev1"),
          startScene: "stage-1",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [
            { step: "sandbox" },
            { step: "devUnscored" },
            {
              step: "deckBuilder",
              operations: [
                {
                  operation: "onePerMaterial",
                  config: { pool: alchemyMaterialPool(alchemyPrototypeMaterials.catalogue) },
                },
                { operation: "shuffle" },
              ],
            },
          ],
          traits: {
            onLoad: "newRun",
            save: { key: "poker-blocks.dev1-run" },
            console: {
              name: "dev1",
              room: 1,
              description:
                "Alchemy playfield preview: one card per material, shuffled and dealt once, unscored.",
            },
            music: { style: "quiet" },
            alchemyMaterials: alchemyPrototypeMaterials,
          },
        } satisfies GameMode,
      ]
    : []),
  {
    id: "dev2",
    scenes: composeScenes("dev2", [rackScenes]),
    startScene: "stage-1",
    flow: standardGameFlow,
    navigation: standardNavigation,
    runSetup: [
      { step: "sandbox" },
      { step: "materialDeck" },
      { step: "startingPassives", count: 2 },
    ],
    traits: {
      onLoad: "resume",
      save: { key: "poker-blocks.dev2-run" },
      console: {
        name: "dev2",
        room: 2,
        description: "Endless play with the material deck and two starting passives in the rack.",
      },
      restartable: { param: "restart" },
      passiveRack: { ...defaultPassiveRack },
      music: { style: "quiet" },
    },
  },
  {
    id: "dev3",
    scenes: composeScenes("dev3", [rackScenes]),
    startScene: "shop",
    flow: standardGameFlow,
    navigation: standardNavigation,
    runSetup: [{ step: "shopPreview", coins: 5 }],
    traits: {
      onLoad: "resume",
      save: { key: "poker-blocks.dev3-run" },
      console: {
        name: "dev3",
        room: 3,
        description: "Opens in a stocked shop with five coins, for trying purchases.",
      },
      restartable: { param: "restart" },
      passiveRack: { ...defaultPassiveRack },
      shop: { ...defaultShop },
      music: { style: "quiet" },
    },
  },
  {
    // Destruction test: a mixed-material structure in which about half the blocks are
    // destructible; double-click one to destroy it. Destroyed blocks leave gaps.
    id: "dev4",
    scenes: composeScenes("dev4", [
      { scenes: playScenes, traits: { devManualBlockDestroyer: { cause: "manual" } } },
    ]),
    startScene: "stage-1",
    flow: standardGameFlow,
    navigation: standardNavigation,
    runSetup: [
      { step: "sandbox" },
      { step: "materialDeck" },
      { step: "destructibleMix", share: 0.5, by: ["manual"] },
      { step: "materialSample" },
    ],
    traits: {
      onLoad: "resume",
      save: { key: "poker-blocks.dev4-run" },
      console: {
        name: "dev4",
        room: 4,
        description:
          "Destruction test: double-click a destructible block in a mixed structure to destroy it.",
      },
      restartable: { param: "restart" },
      music: { style: "quiet" },
    },
  },
  {
    // HUD style audition (#121): the shop, then sandbox play, with a selector that switches the
    // gameplay and shop overlays between the candidate styles. Continue leaves the shop for play.
    id: "dev5",
    // Renumbered from "dev-style"; the old name still works.
    aliases: ["dev-style"],
    scenes: composeScenes("dev5", [
      rackScenes,
      {
        scenes: [...playScenes, "shop"],
        traits: { devHudStyleAudition: { styles: ["artDeco", "preCad"] } },
      },
    ]),
    startScene: "shop",
    flow: standardGameFlow,
    navigation: standardNavigation,
    runSetup: [{ step: "sandbox" }, { step: "materialDeck" }, { step: "shopPreview", coins: 30 }],
    traits: {
      onLoad: "resume",
      save: { key: "poker-blocks.dev5-run" },
      console: {
        name: "dev5",
        room: 5,
        description:
          "HUD style audition: switch the gameplay and shop overlays between candidate styles.",
      },
      restartable: { param: "restart" },
      passiveRack: { ...defaultPassiveRack },
      shop: { ...defaultShop },
      music: { style: "quiet" },
    },
  },
  {
    // Visual experiment (#227): sandbox play with every card made of custard, a clear plastic
    // vessel of slow-settling custard. Turn the structure to watch it level and leave a trace.
    id: "dev6",
    // Renumbered from "dev-custard"; the old name still works.
    aliases: ["dev-custard"],
    scenes: composeScenes("dev6"),
    startScene: "stage-1",
    flow: standardGameFlow,
    navigation: standardNavigation,
    runSetup: [{ step: "sandbox" }, { step: "uniformMaterialDeck", material: "custard" }],
    traits: {
      onLoad: "newRun",
      save: { key: "poker-blocks.dev6-run" },
      console: {
        name: "dev6",
        room: 6,
        description:
          "Sandbox play with every card made of custard, to watch it settle as the structure turns.",
      },
      restartable: { param: "restart" },
      music: { style: "quiet" },
    },
  },
  {
    // Attract-sequence sandbox (#166): the title's background with live tuning sliders, so its
    // feel can be dialled in without editing constants. It opens straight on the title scene.
    id: "dev7",
    // Renumbered from "dev-attract"; the old name still works.
    aliases: ["dev-attract"],
    scenes: composeScenes("dev7", [{ scenes: ["title"], traits: { devAttractTuning: {} } }]),
    startScene: "title",
    flow: standardGameFlow,
    navigation: standardNavigation,
    runSetup: [],
    traits: {
      onLoad: "title",
      save: { key: "poker-blocks.dev7-run" },
      console: {
        name: "dev7",
        room: 7,
        description: "The title’s attract sequence with live tuning sliders.",
      },
      music: { style: "ordinary" },
    },
  },
  ...(import.meta.env.DEV
    ? [
        {
          id: "dev8",
          // Renumbered from "dev-balance"; the old name still works.
          aliases: ["dev-balance"],
          scenes: composeScenes("dev8", [
            { scenes: ["balance-editor"], traits: { devShopBalanceEditor: { backTo: "game" } } },
          ]),
          startScene: "balance-editor",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [],
          traits: {
            onLoad: "scene",
            save: { key: "poker-blocks.dev8-run" },
            console: {
              name: "dev8",
              room: 8,
              description: "The shop balance editor.",
            },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // Every game object by category, one page each, with a preview and its properties.
          id: "dev9",
          scenes: composeScenes("dev9", [
            { scenes: ["object-browser"], traits: { devObjectBrowser: { backTo: "game" } } },
          ]),
          startScene: "object-browser",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [],
          traits: {
            onLoad: "scene",
            save: { key: "poker-blocks.dev9-run" },
            console: {
              name: "dev9",
              room: 9,
              description:
                "Object browser: every game object by category, with a preview and its properties.",
            },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // Drag-and-drop debugging (dev10): ordinary sandbox play that records an action history
          // (the last 30 seconds of interaction events and callbacks, copied with a button) and
          // shows a live panel of when an animation holds drops back and whether the model and the
          // drawn field agree.
          id: "dev10",
          scenes: composeScenes("dev10", [
            { scenes: playScenes, traits: { actionHistory: {}, devDropInspector: {} } },
          ]),
          startScene: "stage-1",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [{ step: "sandbox" }],
          traits: {
            onLoad: "newRun",
            save: { key: "poker-blocks.dev10-run" },
            console: {
              name: "dev10",
              room: 10,
              description:
                "Drag-and-drop debugging: endless play with an action history and a live model/field check.",
            },
            restartable: { param: "restart" },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // The block title, bouncing to the title music over the flying blocks (#295).
          id: "dev11",
          scenes: composeScenes("dev11", []),
          startScene: "title-audition",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [],
          traits: {
            onLoad: "scene",
            save: { key: "poker-blocks.dev11-run" },
            console: {
              name: "dev11",
              room: 11,
              description: "The block title bouncing to the title music over the flying blocks.",
            },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // Letter-block materials and fonts, auditioned with a copyable config export (#296).
          id: "dev12",
          scenes: composeScenes("dev12", [
            { scenes: ["block-designer"], traits: { devBlockDesigner: { backTo: "game" } } },
          ]),
          startScene: "block-designer",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [],
          traits: {
            onLoad: "scene",
            save: { key: "poker-blocks.dev12-run" },
            console: {
              name: "dev12",
              room: 12,
              description:
                "Block designer: letter-block materials and fonts, with a copyable config export.",
            },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // The menu items as word cubes, auditioned before the real menus move to blocks
          // (#303). Their actions are the production menus' own ids; the room only shows them.
          id: "dev13",
          scenes: composeScenes("dev13", [
            {
              scenes: ["menu-blocks"],
              traits: {
                devWordCubeRoom: {
                  backTo: "game",
                  items: [
                    {
                      label: "Continue",
                      action: "continue",
                      enabled: false,
                      description: "Carry on with your saved game.",
                      disabledReason: "There is no saved game to continue.",
                    },
                    { label: "New game", action: "new" },
                    { label: "Settings", action: "openSettings" },
                    { label: "Start", action: "confirmNewGame" },
                    { label: "Cancel", action: "cancelNewGame" },
                    { label: "Resume", action: "resume" },
                    { label: "Quit", action: "quitToTitle" },
                  ],
                },
              },
            },
          ]),
          startScene: "menu-blocks",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [],
          traits: {
            onLoad: "scene",
            save: { key: "poker-blocks.dev13-run" },
            console: {
              name: "dev13",
              room: 13,
              description:
                "The menu items as word cubes, auditioned before the real menus move to blocks.",
            },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // The game's dialogs as springy rows of word cubes, cycling (#347). Each dialog is its
          // own trait; the room shows whichever the scene composes, in turn.
          id: "dev14",
          scenes: composeScenes("dev14", [
            {
              scenes: ["dialogs"],
              traits: {
                devDialogRoom: {
                  backTo: "game",
                  seconds: 6,
                  ...blockMenuMotion,
                },
                titleMenuDialog: gameDialogs.titleMenu,
                newGameDialog: gameDialogs.newGame,
                pauseDialog: gameDialogs.pause,
                stageWonDialog: gameDialogs.stageWon,
                gameOverDialog: gameDialogs.gameOver,
                musicCue: titleMusic,
              },
            },
          ]),
          startScene: "dialogs",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [],
          traits: {
            onLoad: "scene",
            save: { key: "poker-blocks.dev14-run" },
            console: {
              name: "dev14",
              room: 14,
              description: "The game’s dialogs as springy rows of word cubes, cycling.",
            },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // Glass + refractive water + a fading film, measured against custard (#346).
          id: "dev15",
          scenes: composeScenes("dev15", [
            { scenes: ["contained-proof"], traits: { devContainedProof: { backTo: "game" } } },
          ]),
          startScene: "contained-proof",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [],
          traits: {
            onLoad: "scene",
            save: { key: "poker-blocks.dev15-run" },
            console: {
              name: "dev15",
              room: 15,
              description: "Glass, refractive water and a fading film, measured against custard.",
            },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // What each visual costs to draw (#527): registered profiling cases, measured and
          // exported as JSON.
          id: "dev16",
          scenes: composeScenes("dev16", [
            {
              scenes: ["profiler"],
              traits: {
                devProfiler: {
                  backTo: "game",
                  catalogs: [
                    "material",
                    "rack item",
                    "letter block",
                    "menu cube",
                    "exit effect",
                    "optics",
                  ],
                  // The standard sweep runs on entry, its result shown in the room.
                  autoRun: true,
                  sinks: ["screen"],
                },
              },
            },
          ]),
          startScene: "profiler",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [],
          traits: {
            onLoad: "scene",
            save: { key: "poker-blocks.dev16-run" },
            console: {
              name: "dev16",
              room: 16,
              description:
                "Profiler: what each visual costs to draw, measured and exported as JSON.",
            },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // Transparent looks side by side (#524, #675): the same collection, crystal or water optics.
          id: "dev17",
          scenes: composeScenes("dev17", [
            {
              scenes: ["crystal-comparison"],
              traits: {
                devCrystalComparison: {
                  backTo: "game",
                  material: "prismatic",
                  backends: [
                    "current",
                    "approximation",
                    "crystalV3",
                    "refraction",
                    "internal",
                    "calmWater",
                  ],
                  count: 9,
                  seed: 524,
                },
              },
            },
          ]),
          startScene: "crystal-comparison",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [],
          traits: {
            onLoad: "scene",
            save: { key: "poker-blocks.dev17-run" },
            console: {
              name: "dev17",
              room: 17,
              description:
                "Transparent looks side by side: one collection in crystal or water optics.",
            },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // The unattended profiler run (#734): the same devProfiler trait as dev16, composed with
          // the command sink as well, so \`npm run profile\` can collect the record and write
          // JSON, CSV and HTML. Opened by that command; usable by hand too.
          id: "dev18",
          scenes: composeScenes("dev18", [
            {
              scenes: ["profiler"],
              traits: {
                devProfiler: {
                  backTo: "game",
                  catalogs: [
                    "material",
                    "rack item",
                    "letter block",
                    "menu cube",
                    "exit effect",
                    "optics",
                  ],
                  autoRun: true,
                  sinks: ["screen", "command"],
                },
              },
            },
          ]),
          startScene: "profiler",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [],
          traits: {
            onLoad: "scene",
            save: { key: "poker-blocks.dev18-run" },
            console: {
              name: "dev18",
              room: 18,
              description: "The unattended profiler run that npm run profile collects.",
            },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // The smoke and dust audition (#466): an endless table dealt only fire-with-smoke and
          // Earth-with-dust audition cards, equally weighted, from their experimental definitions.
          // Normal play's decks and frequencies are untouched.
          id: "dev19",
          scenes: composeScenes("dev19", [
            {
              scenes: playScenes,
              traits: {
                devEffectAudition: {
                  hint: "Smoke & dust audition: smoke rises from fire; turn the board quickly to shake dust from Earth.",
                },
              },
            },
          ]),
          startScene: "stage-1",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [
            { step: "sandbox" },
            {
              step: "deckBuilder",
              operations: [
                { operation: "standardTemplates" },
                {
                  operation: "assignWeighted",
                  config: {
                    weights: [
                      { material: "fireSmokeAudition", weight: 1 },
                      { material: "earthDustAudition", weight: 1 },
                    ],
                  },
                },
              ],
            },
          ],
          traits: {
            onLoad: "newRun",
            save: { key: "poker-blocks.dev19-run" },
            console: {
              name: "dev19",
              room: 19,
              description:
                "Smoke and dust audition: an endless table of fire-with-smoke and earth-with-dust cards.",
            },
            restartable: { param: "restart" },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // Modifier trial room (#905, epic #820): ordinary sandbox play with the trial bench.
          // The panel offers seeded scenarios, each installing one provisional trial passive
          // (or none, for the baseline); Apply restarts the same scenario and seed with edited
          // settings through the run host. Readouts show geometry, mass and real contributions.
          id: "dev20",
          scenes: composeScenes("dev20", [
            {
              scenes: playScenes,
              traits: {
                devBenchPanel: { scenarios: trialBenchScenarios },
                devTrialReadouts: {},
              },
            },
          ]),
          startScene: "stage-1",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [
            { step: "sandbox" },
            {
              step: "deckBuilder",
              operations: [
                { operation: "standardTemplates" },
                { operation: "assignBalanced", config: { pool: "gameplay" } },
              ],
            },
          ],
          traits: {
            onLoad: "newRun",
            save: { key: "poker-blocks.dev20-run" },
            console: {
              name: "dev20",
              room: 20,
              description:
                "Modifier trial room: endless play with seeded scenarios for provisional trial passives.",
            },
            restartable: { param: "restart" },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // The Flame Bench (#1025, #1008): the regular and aggressive flames and the accepted
          // lantern composition side by side, each tuned on its own.
          id: "dev21",
          scenes: composeScenes("dev21", [
            {
              scenes: ["flame-bench"],
              traits: {
                devFlameBench: {
                  backTo: "game",
                  previews: ["fire", "aggressiveFlame", "flameLantern"],
                  card: 0,
                },
              },
            },
          ]),
          startScene: "flame-bench",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [],
          traits: {
            onLoad: "scene",
            save: { key: "poker-blocks.dev21-run" },
            console: {
              name: "dev21",
              room: 21,
              description:
                "The Flame Bench: regular and aggressive flames and the lantern, each tuned on its own.",
            },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // The real-trigger fixture (#1177; doc/triggered-presentation.md, "Developer audition"):
          // a seeded table of Dev detonators (src/tools/trigger-fixture, installed in development
          // only) beside ordinary victims and resistant survivors. Make one play: the countdown
          // detonators go off through the real trigger commands, a chained one follows, ordinary
          // neighbours exit, steel and gold shudder, and the lone source still explodes.
          id: "dev22",
          scenes: composeScenes("dev22", [{ scenes: playScenes, traits: {} }]),
          startScene: "stage-1",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [
            { step: "sandbox" },
            { step: "devScenario", scenario: triggerFixtureScenario, trialId: "trigger-fixture" },
          ],
          traits: {
            onLoad: "resume",
            save: { key: "poker-blocks.dev22-run" },
            console: {
              name: "dev22",
              room: 22,
              description:
                "The real-trigger fixture: Dev detonators, ordinary victims and resistant survivors.",
            },
            restartable: { param: "restart" },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // The Alchemy Explorer (#1502; doc/alchemy-explorer.md): the recipe graph of the local
          // normalized catalogue (npm run alchemy:acquire && npm run alchemy:normalize), cut at
          // the initial generation limit. Pan by dragging, zoom with the wheel or a pinch.
          id: "dev23",
          scenes: composeScenes("dev23", [
            {
              scenes: ["alchemy-explorer"],
              traits: {
                devAlchemyExplorer: {
                  catalogue: "normalized",
                  cutoff: defaultGenerationCutoff,
                  backTo: "game",
                },
              },
            },
          ]),
          startScene: "alchemy-explorer",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [],
          traits: {
            onLoad: "scene",
            save: { key: "poker-blocks.dev23-run" },
            console: {
              name: "dev23",
              room: 23,
              description:
                "The Alchemy Explorer: the recipe graph of the local normalized catalogue.",
            },
            music: { style: "quiet" },
          },
        } satisfies GameMode,
        {
          // The first playable Alchemy Poker prototype (#1534; doc/alchemy-poker.md): the local
          // normalized catalogue through the initial generation limit, every card dealt one of
          // the four starters at random from the run's seed, recipes applied after scoring and
          // carried through level transitions and saves. No rack, modifiers or shop rules yet.
          id: "dev24",
          scenes: composeScenes("dev24"),
          startScene: "stage-1",
          flow: standardGameFlow,
          navigation: standardNavigation,
          runSetup: [
            {
              step: "deckBuilder",
              operations: [
                { operation: "standardTemplates" },
                {
                  operation: "assignWeighted",
                  config: {
                    weights: ["air", "earth", "fire", "water"].map((id) => ({
                      material: alchemyPlayfieldId("normalized", id),
                      weight: 1,
                    })),
                  },
                },
              ],
            },
          ],
          traits: {
            onLoad: "resume",
            save: { key: "poker-blocks.dev24-run" },
            console: {
              name: "dev24",
              room: 24,
              description:
                "Alchemy Poker prototype: a playable run with the normalized catalogue's materials through generation six.",
            },
            restartable: { param: "restart" },
            music: { style: "ordinary" },
            stageWonGrants: [],
            alchemyMaterials: alchemyPrototypeMaterials,
            alchemyRecipes: { catalogue: alchemyPrototypeMaterials.catalogue },
          },
        } satisfies GameMode,
      ]
    : []),
];
for (const mode of gameModes) gameModeRegistry.register(mode.id, mode);

/** Resolve a mode id or alias; unknown values open the normal game. */
export function gameModeFor(name: string | null): GameMode {
  if (!name) return gameModeRegistry.get("game");
  if (gameModeRegistry.has(name)) return gameModeRegistry.get(name);
  const aliased = gameModeRegistry
    .names()
    .find((id) => gameModeRegistry.get(id).aliases?.includes(name));
  return gameModeRegistry.get(aliased ?? "game");
}

/** The mode a page URL opens: `?mode=`, or the legacy `?room=` alias when `mode` is absent. */
export function gameModeFromParams(params: URLSearchParams): GameMode {
  return gameModeFor(params.get("mode") ?? params.get("room"));
}

/** The console's name for a mode: none for a mode the console does not list. */
export function modeConsoleNames(mode: GameMode): string[] {
  return [mode.traits.console?.name ?? []].flat();
}

/** The modes the developer console lists, by console name, in order. */
export function developerModes(): string[] {
  return gameModeRegistry.names().flatMap((id) => modeConsoleNames(gameModeRegistry.get(id)));
}

/** Whether this page load asks the mode for a fresh run (`&restart=true`). */
export function wantsRestart(mode: GameMode, params: URLSearchParams): boolean {
  return [mode.traits.restartable?.param ?? []].flat().some((p) => params.get(p) === "true");
}

/** A canonical `?mode=` link, or no mode parameter for an unlisted mode. */
export function modeLink(mode: GameMode, href: string): URL {
  const url = new URL(href);
  url.searchParams.delete("mode");
  url.searchParams.delete("room");
  for (const name of modeConsoleNames(mode)) url.searchParams.set("mode", name);
  for (const param of [mode.traits.restartable?.param ?? []].flat()) url.searchParams.delete(param);
  return url;
}
