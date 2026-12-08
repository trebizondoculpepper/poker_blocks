import { unitsToMs, type EffectHandle } from "./visual-events/scheduler";
import type { DropGuideProvider } from "./visual/drop-target-guide";
import { blockName, blockFaceArt } from "./block-presentation";
import { inspectBlock } from "./traits/inspectable";
import { acquiredBonusDescriptor } from "./modifier-registers";
import { cardLook } from "./card-look";
import { createScatterPlacer } from "./shop-scatter";
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { clamp01, easeInOutCubic, lerp } from "./easing";
import { playSfx } from "./audio/sfx";
import { addExtras, createPassiveVisual } from "./passive-visual";
import { passiveAppearance, passiveDefinitions } from "./passives";
import type { ShopOffer } from "./shop-stock";
import { offerKind, type OfferBlock, type OfferDestination } from "./offer-kinds";
import { Registry } from "./core/registry";
import type { CardBlock } from "./cards";
import type { PassiveBlock } from "./passives";
import { createBlockAppearance, disposeMaterialTextures } from "./visual/block-appearance";
import { createPrepassContext, type PrepassReference } from "./visual/appearance-prepass";
import { createMaterialise } from "./visual/materialise";
import type { DragSource, Point } from "./drag-drop";
import { returnToSource, stop as stopReturn, take } from "./return-to-source";
import "./shop-view.css";
import type { ControlGroup } from "./block-menu/control-group";
import { withMotif } from "./visual/motif-face-art";
import { blockOutline } from "./visual/block-outline";
import type { DanceFloor } from "./dance/dance-floor";
import {
  createOfferPresentation,
  type OfferPresentation,
  type ShopOfferPresentationConfig,
} from "./shop-offer-presentation";
import { settleOfferRelease, type OfferReleaseTarget } from "./offer-release";

type DisplayedOffer = {
  offer: ShopOffer;
  item: HTMLElement;
  slot: HTMLElement;
  /** The offer's layout/action root; its dance and feedback layers sit inside (#774). */
  cube: THREE.Object3D;
  presentation: OfferPresentation;
  dispose(): void;
};

type Entrance = { startedAt: number; landed: Set<number> };

export type ShopView = {
  /** The shop's purchase drop target, placed by the shared HUD frame. */
  readonly buyTarget: HTMLElement;
  /**
   * The shop's stock as a drag source (#277), run by dnd-kit like every drag: an offer pressed
   * and moved follows the pointer, and dropped on BUY it's bought.
   */
  readonly dragSource: DragSource<DisplayedOffer>;
  /** Lease a release target to offer drags (#1206; doc/drop-settlement.md); returns the release. */
  releaseTarget(target: OfferReleaseTarget): () => void;
  /**
   * While an offer is dragged (#499): its drop targets and why a drop there would be refused
   * right now, or null reason when it would succeed. Null when nothing is being dragged.
   */
  dragVerdict(): { targets: readonly HTMLElement[]; reason: string | null } | null;
  /**
   * The drag guide's provider for the offer being dragged (#924): its preferred target, if the
   * shop shows it, and the live verdict. Empty while no offer is dragged.
   */
  readonly guideProvider: DropGuideProvider;
  render(offers: readonly ShopOffer[], visible: boolean, animateEntrance?: boolean): void;
  /**
   * The outgoing stock's burn as a shared-scheduler effect (#880; doc/game-architecture.md,
   * "Today's scheduling"): it advances on the presentation clock it is given, staggered in
   * game-time units, and finishes when every offer has burned. Cancelling finishes it at once.
   */
  /** `startMs`: the burn event's scheduled start; a late first frame catches up from it. */
  burnEffect(startMs: number): EffectHandle;
  /** Begin burning the displayed (outgoing) offers; `burnEffect` then advances it (#880). */
  startBurn(reducedMotion: boolean): void;
  /** Settle the outgoing burn at once, as completed: the overload summary (#880). */
  finishBurn(): void;
  /**
   * When the burn in progress settles (#880): true if it ran to its end, false if it was cleared
   * away (the scene left, a new run). True at once when nothing is burning.
   */
  outgoingDone(): Promise<boolean>;
  /** Draw one frame; `delta` (seconds) advances the stock's ambient motion (#774). */
  frame(delta?: number): void;
  /**
   * Present the stock's dance and hover emphasis with this configuration, or rest it (null).
   * Called by the scene's `shopOfferPresentation` controller trait (#774).
   */
  present(config: Partial<ShopOfferPresentationConfig> | null): void;
  dispose(): void;
};

type OfferCube = {
  cube: THREE.Object3D;
  /** Passes its look needs before the shop's render (#970). */
  prepasses?: readonly PrepassReference[];
  dispose(): void;
};

/** How the shop draws and names one kind of offer (#67); the rules are in src/offer-kinds.ts. */
export type OfferView<Block extends OfferBlock> = {
  cube(block: Block): OfferCube;
  name(block: Block): string;
  /** Its inspection text, shown on hover and read out. */
  describe(block: Block): string;
  /** A class for the offer's button. */
  className: string;
  /** Destination explained to the player and used by the purchase flight. */
  purchaseDescription: string;
  flightTarget: "deck" | "rack";
  /**
   * Where dropping it buys it: the BUY box, and for a passive the rack itself, where it will
   * be installed. A target the shop doesn't show (no rack) is skipped.
   */
  dropTargets: readonly ("buy" | "rack")[];
  /**
   * The one of `dropTargets` the drag guide points to (#924; doc/presentation-contracts.md,
   * "Laser target-guide controller"): BUY for a card, the rack for a rack item. Guidance only;
   * every listed target still accepts the drop.
   */
  preferredTarget: "buy" | "rack";
};

const offerViews = new Registry<OfferView<OfferBlock>>("offer view");

/** Whether an offer kind has a view, so a shop holding one can be drawn. */
export const hasOfferView = (kind: string): boolean => offerViews.has(kind);

/** Register how a kind of offer looks in the shop. */
export function registerOfferView<Block extends OfferBlock>(
  name: string,
  view: OfferView<Block>,
): void {
  offerViews.register(name, view as unknown as OfferView<OfferBlock>);
}

/**
 * The shop's drag-guide provider (#924, #501, #502; doc/presentation-contracts.md, "Laser
 * target-guide controller"): the dragged offer's preferred target, as its registered view names
 * it, and the live purchase verdict for its kind's destination. Guidance only: it applies no rule
 * of its own, and every target in the view's `dropTargets` still accepts the drop. Empty while
 * no offer is dragged.
 */
export function shopGuideProvider(
  dragged: () => ShopOffer | null,
  targets: Readonly<Record<"buy" | "rack", readonly HTMLElement[]>>,
  verdict: (id: string, destination: OfferDestination) => { reason: string } | null,
): DropGuideProvider {
  return {
    preferred: () => {
      const offer = dragged();
      return offer ? targets[offerViews.get(offer.kind).preferredTarget] : [];
    },
    refusal: () => {
      const offer = dragged();
      return offer ? (verdict(offer.block.id, offerKind(offer).destination)?.reason ?? null) : null;
    },
  };
}

/** A price in words: "1 coin", "4 coins". */
const coins = (amount: number) => `${amount} coin${amount === 1 ? "" : "s"}`;

/** A passive offer's token: its own shape and faces (src/passive-visual.ts). */
function passiveCube(block: PassiveBlock): OfferCube {
  const appearance = passiveAppearance(block);
  const visual = createPassiveVisual(appearance, 1.35);
  const mesh = new THREE.Mesh(visual.geometry, visual.materials);
  addExtras(mesh, visual.extras);
  const edgeMaterial = new THREE.LineBasicMaterial({ color: appearance.palette.edge });
  mesh.add(new THREE.LineSegments(visual.edges, edgeMaterial));
  return {
    cube: mesh,
    prepasses: visual.prepasses,
    dispose: () => {
      visual.dispose();
      edgeMaterial.dispose();
    },
  };
}

/** A card offer's cube: the same appearance as a card on the table. */
function cardCube(block: CardBlock): OfferCube {
  const look = cardLook(block);
  const appearance = createBlockAppearance(
    blockFaceArt(block, {
      face: look.cardFace,
      artwork: look.cardArtwork?.paint,
      caption: look.cardArtwork?.caption,
      bonus: acquiredBonusDescriptor(block),
    }),
    look,
    1.35,
  );
  const mesh = new THREE.Mesh(appearance.geometry, appearance.materials);
  const outline = blockOutline(appearance);
  const edgeGeometry = outline.geometry;
  const edgeMaterial = outline.material as THREE.LineBasicMaterial;
  mesh.add(outline);
  for (const extra of appearance.extras ?? []) mesh.add(extra);
  return {
    cube: mesh,
    prepasses: appearance.prepasses,
    dispose: () => {
      appearance.geometry.dispose();
      for (const texture of appearance.textures) texture.dispose();
      for (const material of new Set([
        ...appearance.materials,
        ...(appearance.boardMaterials ?? []),
      ]))
        material.dispose();
      // An extra's own texture copy is freed; one shared with every block is not (#662).
      disposeMaterialTextures(
        (appearance.extras ?? []).flatMap((extra) =>
          ([] as THREE.Material[]).concat(extra.material),
        ),
      );
      for (const extra of appearance.extras ?? [])
        for (const material of ([] as THREE.Material[]).concat(extra.material)) material.dispose();
      edgeGeometry.dispose();
      edgeMaterial.dispose();
    },
  };
}

registerOfferView<CardBlock>("card", {
  cube: cardCube,
  name: (block) => blockName(block),
  describe: (block) => inspectBlock(block) ?? blockName(block),
  className: "is-card",
  purchaseDescription: "BUY to add to the deck",
  flightTarget: "deck",
  dropTargets: ["buy"],
  preferredTarget: "buy",
});

registerOfferView<PassiveBlock>("passive", {
  cube: passiveCube,
  name: (block) => passiveDefinitions.get(block.definitionId).name,
  describe: (block) => block.traits.inspectable.inspect(),
  className: "is-passive",
  purchaseDescription: "BUY or the passive rack to install it",
  flightTarget: "rack",
  dropTargets: ["buy", "rack"],
  preferredTarget: "rack",
});

// A transmogrifier (#388): an Items-rack item, shown as its passive token until its own look
// (#391), bought like a passive.
registerOfferView<PassiveBlock>("transmogrifier", {
  cube: passiveCube,
  name: (block) => passiveDefinitions.get(block.definitionId).name,
  describe: (block) => block.traits.inspectable.inspect(),
  className: "is-passive",
  purchaseDescription: "BUY or the Items rack to keep it",
  flightTarget: "rack",
  dropTargets: ["buy", "rack"],
  preferredTarget: "rack",
});

// The Nothingifier (#156): an Items-rack item, drawn as its empty dotted cube.
registerOfferView<PassiveBlock>("nothingifier", {
  cube: passiveCube,
  name: (block) => passiveDefinitions.get(block.definitionId).name,
  describe: (block) => block.traits.inspectable.inspect(),
  className: "is-passive",
  purchaseDescription: "BUY or the Items rack to keep it",
  flightTarget: "rack",
  dropTargets: ["buy", "rack"],
  preferredTarget: "rack",
});

/** Shop stock is drawn with the same real cube appearances as cards and installed passives. */
export function createShopView(
  host: HTMLElement,
  rack: HTMLElement | null,
  price: (offer: ShopOffer) => number,
  buy: (id: string, destination: OfferDestination) => boolean,
  onEntranceDone: () => void,
  deckSize: () => number,
  reducedMotion: () => boolean,
  /** Why buying would be refused now, without buying (`GameRun.purchaseVerdict`, #499). */
  verdict: (id: string, destination: OfferDestination) => { reason: string } | null,
  /** The shared dance floor and the stock's presentation configuration (#774). */
  presentation: {
    floor: Pick<DanceFloor, "join">;
    /** The shared control group the Buy block is drawn in (#1077, #1078); none, no cube. */
    controls?: Pick<ControlGroup, "place">;
  },
): ShopView {
  const stock = document.createElement("section");
  stock.className = "shop-stock";
  stock.setAttribute("aria-label", "Shop stock");
  const buyTarget = document.createElement("div");
  buyTarget.className = "shop-buy-target";
  buyTarget.setAttribute("aria-label", "Buy offer");
  // The Buy control is a 3D block (#1077; doc/shop-control-blocks.md): a gold cube with BUY and a
  // coin motif, on the shared control stage. The contextual line and deck counter stay as text.
  buyTarget.innerHTML =
    '<div class="shop-buy-cube"></div><span>Cards to deck · Passives to rack</span><small></small>';
  host.append(stock, buyTarget);
  const buyCubeHost = buyTarget.querySelector<HTMLElement>(".shop-buy-cube")!;
  let buyVisible = false;
  let buyCovered = false;
  // On the group's one shared control stage, over this slot (#1078): no renderer of its own.
  const buyControl = presentation.controls?.place(buyCubeHost, {
    id: "buy",
    label: "BUY",
    description: "Drop an offer here to buy it: cards go to your deck, passives to the rack.",
    cube: { material: "gold", artwork: withMotif({ handler: "coin" }), precession: {} },
  });
  const showBuy = () => buyControl?.setHidden(!buyVisible || buyCovered);
  showBuy();
  /** The Buy cube's current bounds: where purchases fly to (its explicit destination anchor). */
  const buyDestination = {
    getBoundingClientRect: () => {
      const region = buyControl?.hitRegion();
      return region
        ? new DOMRect(region.left, region.top, region.width, region.height)
        : buyCubeHost.getBoundingClientRect();
    },
  } as HTMLElement;
  const flightTargets = { deck: buyDestination, rack: rack ?? buyTarget };
  /** The elements an offer may be dropped on to buy it, by the names views give them. */
  const dropTargets = { buy: [buyTarget], rack: [rack ?? []].flat() };
  const sign = document.createElement("div");
  sign.className = "shop-open-sign";
  sign.textContent = "SHOP OPEN";
  sign.setAttribute("aria-hidden", "true");
  const skip = document.createElement("button");
  skip.type = "button";
  skip.className = "shop-entrance-skip";
  skip.textContent = "Skip entrance";
  skip.hidden = true;
  skip.addEventListener("click", () => {
    finishEntrance();
    frame();
  });
  host.append(sign, skip);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x788091, 2.4));
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.5);
  keyLight.position.set(-3, 5, 8);
  scene.add(keyLight);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 50);
  camera.position.z = 15;
  // The shop's own prepass context (#970): its renderer's targets, for the offers it shows.
  const prepasses = createPrepassContext();
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = "shop-cubes-canvas";
  renderer.domElement.setAttribute("aria-hidden", "true");
  host.append(renderer.domElement);
  // The shop draws on its own WebGL context, so it can't use the table's prefiltered
  // reflections: a metal offer would reflect nothing and look black (#200). It prefilters the
  // same studio room for itself.
  const reflections = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04);
  const displayed: DisplayedOffer[] = [];
  /** The configuration the scene's controller trait presents the stock with, or null. */
  let presented: Partial<ShopOfferPresentationConfig> | null = null;
  let burn: {
    /** The presentation time (ms) of its first update, the burn's start. */
    startedAt: number | null;
    seconds: number;
    reduced: boolean;
    jobs: {
      entry: DisplayedOffer;
      delay: number;
      lastAt: number;
      effect?: ReturnType<typeof createMaterialise>;
    }[];
    resolve(): void;
  } | null = null;
  let burnPromise: Promise<void> | null = null;
  /** Whether the last burn ran to its end, rather than being cleared away (#880). */
  let burnCompleted = false;
  let entrance: Entrance | null = null;
  const pixelsPerUnit = 50;
  let canvasWidth = 0;
  let canvasHeight = 0;

  function clear(): void {
    finishEntrance();
    for (const job of burn?.jobs ?? []) job.effect?.finish();
    burn?.resolve();
    burn = null;
    burnPromise = null;
    for (const entry of displayed) {
      stopReturn(entry.item);
      scene.remove(entry.cube);
      entry.dispose();
    }
    displayed.length = 0;
  }

  function finishEntrance(): void {
    const wasEntering = entrance !== null;
    entrance = null;
    stock.inert = false;
    stock.classList.remove("is-entering");
    sign.classList.remove("is-visible");
    skip.hidden = true;
    if (wasEntering) onEntranceDone();
  }

  /** An offer's cube, holding its look's prepasses in the shop's context until disposed (#970). */
  function makeCube(
    offer: ShopOffer,
    order: number,
  ): { cube: THREE.Object3D; presentation: OfferPresentation; dispose(): void } {
    const made = offerViews.get(offer.kind).cube(offer.block);
    const release = prepasses.require(made.prepasses ?? []);
    reflectInShop(made.cube, reflections.texture);
    const layered = createOfferPresentation(made.cube, {
      id: offer.block.id,
      order,
      floor: presentation.floor,
    });
    layered.present(presented);
    return {
      cube: layered.root,
      presentation: layered,
      dispose: () => {
        layered.dispose();
        release();
        made.dispose();
      },
    };
  }

  /** Forward the offer's real pointer and focus to its interaction-state provider (#774). */
  function followInput(item: HTMLElement, offer: OfferPresentation): void {
    const forward = (dom: string, type: string) =>
      item.addEventListener(dom, () => offer.input(type));
    forward("pointerenter", "input.enter");
    forward("pointerleave", "input.leave");
    forward("pointercancel", "input.leave");
    forward("focus", "input.focus");
    forward("blur", "input.blur");
    forward("pointerdown", "input.press");
    forward("pointerup", "input.release");
  }

  const contains = (element: HTMLElement | null, x: number, y: number) => {
    if (!element) return false;
    const box = element.getBoundingClientRect();
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  };

  /** A bought offer travels to the deck badge or the installed-passive rack. */
  function animatePurchase(from: DOMRect, label: string, target: HTMLElement): void {
    if (reducedMotion()) return;
    const to = target.getBoundingClientRect();
    const flight = document.createElement("div");
    flight.className = "shop-purchase-flight";
    flight.textContent = label;
    flight.style.left = `${from.left + from.width / 2}px`;
    flight.style.top = `${from.top + from.height / 2}px`;
    document.body.append(flight);
    const dx = to.left + to.width / 2 - from.left - from.width / 2;
    const dy = to.top + to.height / 2 - from.top - from.height / 2;
    const animation = flight.animate(
      [
        { transform: "translate(0, 0) scale(1)", opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.35)`, opacity: 0.25 },
      ],
      { duration: 480, easing: "cubic-bezier(.2,.7,.2,1)", fill: "forwards" },
    );
    void animation.finished.then(
      () => flight.remove(),
      () => flight.remove(),
    );
  }

  // Each offer keeps its scatter spot while the stock changes (#122).
  const placeOffers = createScatterPlacer();

  function render(offers: readonly ShopOffer[], visible: boolean, animateEntrance = false): void {
    stock.hidden = buyTarget.hidden = renderer.domElement.hidden = !visible;
    buyVisible = visible;
    showBuy();
    buyTarget.querySelector("small")!.textContent = `DECK ${deckSize()}`;
    clear();
    stock.replaceChildren();
    stock.classList.remove("is-burning");
    if (!visible) return;
    const spots = placeOffers(offers.map((offer) => offer.block.id));
    for (const [order, offer] of offers.entries()) {
      const view = offerViews.get(offer.kind);
      const name = view.name(offer.block);
      const description = view.describe(offer.block);
      const destination = view.purchaseDescription;
      const item = document.createElement("button");
      item.type = "button";
      item.className = `shop-offer ${view.className}`;
      const spot = spots.get(offer.block.id)!;
      item.style.setProperty("--x", String(spot.x));
      item.style.setProperty("--y", String(spot.y));
      item.setAttribute(
        "aria-label",
        `${description}, ${coins(price(offer))}, drag to ${destination}`,
      );
      const slot = document.createElement("span");
      slot.className = "shop-cube-slot";
      const label = document.createElement("span");
      label.className = "shop-offer-label";
      // Name and price are separate, so a small spot can shorten the name but never the price.
      const labelName = document.createElement("span");
      labelName.className = "shop-offer-name";
      labelName.textContent = name;
      const labelPrice = document.createElement("span");
      labelPrice.className = "shop-offer-price";
      labelPrice.textContent = coins(price(offer));
      label.append(labelName, labelPrice);
      item.dataset.label = `${name} · ${coins(price(offer))}`;
      const tooltip = document.createElement("span");
      tooltip.className = "shop-offer-description";
      tooltip.textContent = description;
      item.append(slot, label, tooltip);
      const cube = makeCube(offer, order);
      cube.cube.rotation.set(-0.34, 0.48, 0);
      followInput(item, cube.presentation);
      scene.add(cube.cube);
      displayed.push({ offer, item, slot, ...cube });
      stock.append(item);
    }
    if (animateEntrance && displayed.length > 0) {
      entrance = { startedAt: performance.now(), landed: new Set() };
      stock.inert = true;
      stock.classList.add("is-entering");
      sign.classList.add("is-visible");
      skip.hidden = false;
      playSfx("shop.stock.toss");
    }
    frame();
  }

  /** The burn's timing, in game-time units (#880): one offer, several, or reduced motion. */
  const burnUnits = { single: 22.5, several: 15.75, reduced: 6, stagger: 6.75 };

  /** Start burning every displayed offer; the burn advances only through `advanceBurn`. */
  function startBurn(reducedMotion: boolean): void {
    finishEntrance();
    if (burnPromise) return;
    burnCompleted = false;
    // Nothing left to burn (all bought): still an exit to wait on, which the scheduled effect
    // settles on its first update, so the run waits for the exit scope and its cue.
    if (displayed.length === 0) {
      burnPromise = new Promise((resolve) => {
        burn = { startedAt: null, seconds: 0, reduced: reducedMotion, jobs: [], resolve };
      });
      return;
    }
    stock.classList.add("is-burning");
    buyTarget.hidden = true;
    const seconds =
      unitsToMs(
        reducedMotion
          ? burnUnits.reduced
          : displayed.length === 1
            ? burnUnits.single
            : burnUnits.several,
      ) / 1000;
    const stagger =
      reducedMotion || displayed.length === 1
        ? 0
        : unitsToMs(burnUnits.stagger) / (displayed.length - 1);
    burnPromise = new Promise((resolve) => {
      burn = {
        startedAt: null,
        seconds,
        reduced: reducedMotion,
        jobs: displayed.map((entry, index) => ({
          entry,
          delay: index * stagger,
          lastAt: 0,
        })),
        resolve,
      };
    });
  }

  /** Advance the burn to presentation time `now` (ms): finished once every offer has burned. */
  function advanceBurn(now: number): "running" | "finished" {
    if (!burn) return "finished";
    burn.startedAt ??= now;
    const startedAt = burn.startedAt;
    for (const job of burn.jobs) {
      if (now < startedAt + job.delay) continue;
      if (!job.effect) {
        job.entry.item.classList.add("is-burning");
        job.entry.cube.traverse((part) => {
          if (part instanceof THREE.LineSegments) part.visible = false;
        });
        job.effect = createMaterialise(job.entry.cube, {
          seconds: burn.seconds,
          reduced: burn.reduced,
          out: true,
        });
        // From its intended start, so a late frame advances it rather than restarting it.
        job.lastAt = startedAt + job.delay;
      }
      job.effect.update((now - job.lastAt) / 1000);
      job.lastAt = now;
    }
    if (!burn.jobs.every(({ effect }) => effect && !effect.running)) return "running";
    burnCompleted = true;
    render([], false);
    return "finished";
  }

  /**
   * Settle the outgoing burn at once, as completed (#880): the summary when the scheduler could
   * not admit the burn's effect, so the run is never left waiting.
   */
  function finishBurn(): void {
    // Completed, even if the scheduler has just cleared the burn while failing it: the wait,
    // which reads this when it settles, then lets the run move on.
    burnCompleted = true;
    if (!burn) return;
    for (const job of burn.jobs) job.effect?.finish();
    render([], false);
  }

  function burnEffect(startMs: number): EffectHandle {
    if (burn && burn.startedAt === null) burn.startedAt = startMs;
    return {
      update: advanceBurn,
      // Cut short (the scene left, a new run): the offers go at once, not completed.
      cancel: () => {
        if (burn) render([], false);
      },
      dispose: () => {},
    };
  }

  /**
   * Keep the scatter below the passive rack wherever the rack is drawn (#122): its position
   * varies with the screen, so the clearance is measured rather than guessed in CSS.
   */
  let measured = "";
  function clearRack(): void {
    if (!rack || rack.hidden) return;
    const hostTop = host.getBoundingClientRect().top;
    const clear = Math.round(rack.getBoundingClientRect().bottom - hostTop + 8);
    // What is left between the rack and the BUY target, wherever the layout puts it.
    const bottom = buyTarget.hidden
      ? host.clientHeight - 100
      : Math.round(buyTarget.getBoundingClientRect().top - hostTop - 8);
    const key = `${clear},${bottom}`;
    if (key === measured) return;
    measured = key;
    stock.style.setProperty("--scatter-top-clear", `${clear}px`);
    stock.style.setProperty("--scatter-bottom", `${bottom}px`);
    stock.style.setProperty("--scatter-room", `${bottom - clear}px`);
  }

  function frame(delta = 0): void {
    if (renderer.domElement.hidden) return;
    // Coins, rack space or stock may change mid-drag: the verdict follows them (#499).
    refreshGuidance();
    clearRack();
    const bounds = host.getBoundingClientRect();
    const width = Math.max(1, Math.round(bounds.width));
    const height = Math.max(1, Math.round(bounds.height));
    if (width !== canvasWidth || height !== canvasHeight) {
      canvasWidth = width;
      canvasHeight = height;
      renderer.setSize(width, height, false);
      camera.left = -width / (2 * pixelsPerUnit);
      camera.right = width / (2 * pixelsPerUnit);
      camera.top = height / (2 * pixelsPerUnit);
      camera.bottom = -height / (2 * pixelsPerUnit);
      camera.updateProjectionMatrix();
    }
    const elapsed = entrance ? performance.now() - entrance.startedAt : 0;
    const cameraProgress = easeInOutCubic(clamp01(elapsed / 1700));
    camera.position.set(
      entrance ? lerp(-1.7, 0, cameraProgress) : 0,
      entrance ? lerp(3.2, 0, cameraProgress) : 0,
      15,
    );
    camera.lookAt(camera.position.x, camera.position.y, 0);
    for (const [index, entry] of displayed.entries()) {
      // An action owns the pose while the offer enters, is carried, flies back or burns; the
      // dance and hover layers rest until it is back in its slot (doc/shop-stock-motion.md).
      const busy =
        entrance !== null ||
        burn !== null ||
        dragging?.entry === entry ||
        entry.item.classList.contains("is-returning");
      entry.presentation.update(delta, busy, reducedMotion());
      const slot = entry.slot.getBoundingClientRect();
      // The DOM slot is the hit area and the projection's size reference. Keep the WebGL
      // offer inside it when compact landscape CSS shrinks the slot.
      entry.cube.scale.setScalar(slot.width / 90);
      const x = (slot.left + slot.width / 2 - bounds.left - width / 2) / pixelsPerUnit;
      const y = (height / 2 - (slot.top + slot.height / 2 - bounds.top)) / pixelsPerUnit;
      if (!entrance) {
        entry.cube.position.set(x, y, 0);
        entry.cube.rotation.set(-0.34, 0.48, 0);
        continue;
      }
      const start = 470 + index * 155;
      const progress = clamp01((elapsed - start) / 830);
      const travel = easeInOutCubic(progress);
      const bounce = progress < 0.72 ? 0 : Math.sin(((progress - 0.72) / 0.28) * Math.PI) * 0.25;
      entry.cube.position.set(
        x + lerp(index % 2 ? 2.1 : -2.1, 0, travel),
        y + lerp(5.3, 0, travel) + bounce,
        0,
      );
      entry.cube.rotation.set(
        -0.34 + (1 - travel) * (index + 1) * 1.4,
        0.48 + (1 - travel) * (index + 1) * 2.1,
        (1 - travel) * 1.8,
      );
      if (progress === 1 && !entrance.landed.has(index)) {
        entrance.landed.add(index);
        playSfx("shop.stock.land");
      }
    }
    if (entrance) {
      sign.style.setProperty(
        "--shop-sign-offset",
        `${lerp(-110, 0, easeInOutCubic(clamp01(elapsed / 850)))}vh`,
      );
      // The sign fades out as the last offer lands, so it never vanishes mid-fade.
      const landedAt = 470 + (displayed.length - 1) * 155 + 830;
      sign.style.opacity = String(clamp01((landedAt - elapsed) / 350));
      if (elapsed >= landedAt) finishEntrance();
    }
    prepasses.render({
      renderer,
      scene,
      camera,
      hide: scene,
      delta: 0,
      reducedMotion: reducedMotion(),
    });
    renderer.render(scene, camera);
  }

  /** Targets leased to the shop that answer a released offer with a typed outcome (#1206). */
  const releaseTargets = new Set<OfferReleaseTarget>();
  /** Each release's settlement generation. */
  let releaseGeneration = 0;
  /** The offer being dragged and where its press went down. */
  let dragging: { entry: DisplayedOffer; press: Point } | null = null;
  /** The live verdict for the dragged offer (#499), refreshed every frame while it is dragged. */
  let guidance: { targets: HTMLElement[]; reason: string | null } | null = null;
  function refreshGuidance(): void {
    if (!dragging) return;
    const { offer } = dragging.entry;
    const targets = offerViews.get(offer.kind).dropTargets.flatMap((name) => dropTargets[name]);
    const reason = verdict(offer.block.id, offerKind(offer).destination)?.reason ?? null;
    guidance = { targets, reason };
    for (const target of targets)
      if (reason) target.dataset.refusal = reason;
      else delete target.dataset.refusal;
  }
  function clearGuidance(): void {
    for (const target of guidance?.targets ?? []) delete target.dataset.refusal;
    guidance = null;
  }
  const dragSource: DragSource<DisplayedOffer> = {
    surface: stock,
    pick(clientX, clientY) {
      // While the stock tosses in or burns out, nothing can be picked up.
      if (burn || stock.inert) return null;
      return displayed.find(({ item }) => contains(item, clientX, clientY)) ?? null;
    },
    begin(entry, press) {
      // Retaken while flying back (#482): carry on from where it is, not from its slot.
      const here = take(entry.item, () => getComputedStyle(entry.item).translate);
      dragging = {
        entry,
        press: { clientX: press.clientX - here.x, clientY: press.clientY - here.y },
      };
      entry.item.classList.add("is-dragging");
      refreshGuidance();
    },
    move({ clientX, clientY }) {
      if (!dragging) return;
      const { entry, press } = dragging;
      entry.item.style.translate = `${clientX - press.clientX}px ${clientY - press.clientY}px`;
    },
    end({ clientX, clientY }, canceled) {
      if (!dragging) return;
      const { entry } = dragging;
      dragging = null;
      clearGuidance();
      // Refused or let go off every target, the offer flies back to its slot (#482).
      const putBack = () => {
        entry.item.classList.remove("is-dragging");
        returnToSource(entry.item, { reducedMotion: reducedMotion(), className: "is-returning" });
      };
      const view = offerViews.get(entry.offer.kind);
      const from = entry.item.getBoundingClientRect();
      const label = entry.item.dataset.label ?? "";
      // Source-settled outcomes (#1206; src/offer-release.ts): a leased release target answers
      // first, else the ordinary purchase target decides.
      settleOfferRelease(
        {
          owns: () => displayed.includes(entry),
          putBack,
          buy: () => buy(entry.offer.block.id, offerKind(entry.offer).destination),
          purchased: () => {
            animatePurchase(from, label, flightTargets[view.flightTarget]);
            entry.item.style.translate = "";
            entry.item.classList.remove("is-dragging");
          },
        },
        {
          generation: ++releaseGeneration,
          canceled,
          inert: Boolean(burn),
          target: [...releaseTargets].find((target) => target.contains(clientX, clientY)) ?? null,
          onPurchaseTarget: view.dropTargets
            .flatMap((name) => dropTargets[name])
            .some((target) => contains(target, clientX, clientY)),
        },
      );
    },
  };

  return {
    buyTarget,
    dragSource,
    /**
     * Lease a release target to the shop's offer drags (#1206): while held, a release over it is
     * answered by its typed outcome with the offer's settlement. Returns the release.
     */
    releaseTarget(target: OfferReleaseTarget): () => void {
      releaseTargets.add(target);
      return () => void releaseTargets.delete(target);
    },
    dragVerdict: () => guidance && { targets: [...guidance.targets], reason: guidance.reason },
    guideProvider: shopGuideProvider(() => dragging?.entry.offer ?? null, dropTargets, verdict),
    render,
    burnEffect,
    startBurn,
    finishBurn,
    outgoingDone() {
      const running = burnPromise;
      return running ? running.then(() => burnCompleted) : Promise.resolve(true);
    },
    frame,
    present(config) {
      presented = config;
      // The scene's own lifecycle: covered (null) hides the Buy cube, resumed shows it (#1291).
      buyCovered = config === null;
      showBuy();
      for (const entry of displayed) {
        entry.presentation.present(config);
        // A fresh provider starts from the offer's real input state: focus and hover don't
        // change just because the scene was covered and resumed.
        if (entry.item.matches(":hover")) entry.presentation.input("input.enter");
        if (document.activeElement === entry.item) entry.presentation.input("input.focus");
      }
    },
    dispose: () => {
      clear();
      prepasses.dispose();
      reflections.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      stock.remove();
      buyControl?.remove();
      buyTarget.remove();
      sign.remove();
      skip.remove();
    },
  };
}

/** Point every reflective material in an offer at the shop's own reflections (#200). */
function reflectInShop(object: THREE.Object3D, environment: THREE.Texture): void {
  object.traverse((child) => {
    const materials = (child as THREE.Mesh).material;
    for (const material of [materials].flat())
      if (material && "envMap" in material && material.envMap) {
        material.envMap = environment;
        material.needsUpdate = true;
      }
  });
}
