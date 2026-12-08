/**
 * The Alchemy Explorer (#1502; doc/alchemy-explorer.md, "Scene trait, lifecycle and mode"): a
 * developer panel that loads a configured catalogue source, applies the configured generation
 * cutoff and draws the recipe graph with pan and zoom. It owns its DOM, SVG and gesture binding
 * and owns no run state. Built only while shown (src/main.ts wraps it in `lazyRoom`), so hiding
 * disposes everything. Developer-only: production never imports it.
 */
import { Gesture } from "@use-gesture/vanilla";
import { loadMaterialDefinitions } from "../../alchemy/catalogue-sources";
import { artworkPromptsFor, noArtworkPrompts, type ArtworkPromptLookup } from "./artwork-prompts";
import { generationDepths, withinCutoff } from "../../alchemy/generation";
import { buildRecipeGraph, subgraph, type RecipeGraph } from "../../alchemy/graph";
import { layoutRecipeGraph } from "../../alchemy/layout";
import { materialIcon, type AlchemyMaterialDefinition } from "../../alchemy/material-definitions";
import { materialMetadata, recipeParts } from "../../alchemy/metadata";
import type { Catalogue } from "../../alchemy/records";
import { playSfx } from "../../audio/sfx";
import { gameModeFor, modeLink, type SceneTraits } from "../../game-modes";
import {
  buildProviders,
  defaultExploreDepth,
  detailLinks,
  explore,
  renderExplored,
  routeHref,
  routeOf,
  type ExplorableModel,
  type ExplorableProviders,
} from "./explorable";
import {
  clampOffset,
  inspectNode,
  inspectorModel,
  type DescribedArtwork,
  type InspectorModel,
} from "./inspector";
import { renderRecipeGraph } from "./render";
import { fitView, graphViewControls, viewportOf, type GraphView } from "./view";
import "./alchemy-explorer.css";
// Register the material and recipe detail page providers (#1525, #1526).
import "./material-explorable";
import "./recipe-explorable";

export type AlchemyExplorerConfig = SceneTraits["devAlchemyExplorer"];
export type AlchemyExplorer = {
  show(config: AlchemyExplorerConfig): void;
  hide(): void;
  dispose(): void;
};

/**
 * What the panel shows for a catalogue: the graph to draw, the summary line above it and the
 * inspector's model. Derived values come from the whole graph, so the cutoff never changes them.
 * The material definitions composed for the catalogue give each material's icon (#1521); without
 * them no material has artwork.
 */
export function explorerView(
  catalogue: Catalogue,
  cutoff: number | undefined,
  definitions: readonly AlchemyMaterialDefinition[] = [],
  prompts: ArtworkPromptLookup = noArtworkPrompts,
): {
  graph: RecipeGraph;
  depths: ReturnType<typeof generationDepths>;
  summary: string;
  inspector: InspectorModel;
  explorable: ExplorableModel;
} {
  const whole = buildRecipeGraph(catalogue);
  const depths = generationDepths(whole, catalogue.starters);
  const inspector = inspectorModel(
    whole,
    depths,
    materialMetadata(whole, catalogue.starters, depths),
    recipeParts(whole),
    new Map(
      definitions.flatMap((definition) => {
        const icon = materialIcon(definition);
        return icon ? [[definition.identity.id, icon] as const] : [];
      }),
    ),
  );
  const explorable = { catalogue, graph: whole, derived: inspector, prompts };
  const total = `${whole.elements.length} elements, ${whole.recipes.length} recipes`;
  if (cutoff === undefined)
    return { graph: whole, depths, summary: `Whole graph: ${total}`, inspector, explorable };
  const { elements, recipes, counts } = withinCutoff(whole, depths, cutoff);
  return {
    graph: subgraph(whole, elements, recipes),
    depths,
    inspector,
    explorable,
    summary:
      `Cutoff ${cutoff}: ${counts.elementsKept} elements and ${counts.recipesKept} recipes of ${total}` +
      ` (by generation ${counts.elementsByGeneration.join(" / ")}; ${counts.elementsBeyondCutoff} beyond the cutoff, ` +
      `${counts.unreachableElements} unreachable, ${counts.recipesDropped} recipes dropped)`,
  };
}

export function createAlchemyExplorer(host: HTMLElement): AlchemyExplorer {
  const root = document.createElement("section");
  root.className = "alchemy-explorer";
  root.hidden = true;
  root.innerHTML = `
    <header class="alchemy-explorer-header">
      <a class="alchemy-explorer-back" data-explorer="back">Back to the game</a>
      <h1>Alchemy Explorer</h1>
      <p class="alchemy-explorer-summary" data-explorer="summary" role="status"></p>
    </header>
    <div class="alchemy-explorer-viewport" data-explorer="viewport"></div>
    <div class="alchemy-detail" data-explorer="detail" hidden></div>
    <aside class="alchemy-inspector" data-explorer="inspector" aria-label="Inspector">
      <header class="alchemy-inspector-header" data-explorer="inspector-header">Inspector</header>
      <div class="alchemy-inspector-body" data-explorer="inspector-body" role="status"></div>
    </aside>`;
  host.append(root);
  const part = <T extends Element = HTMLElement>(name: string) =>
    root.querySelector<T>(`[data-explorer="${name}"]`)!;
  part("back").addEventListener("click", () => playSfx("ui.back"));

  const viewport = part("viewport");
  const view: GraphView = { x: 0, y: 0, scale: 1 };
  const apply = () => {
    const svg = viewport.querySelector<SVGSVGElement>("svg");
    if (svg) svg.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  };
  // The node inspector (doc/alchemy-explorer.md, "Node inspector"): selection, details and a
  // header drag of its own, outside the viewport, so it and the graph never move each other.
  const inspector = part("inspector");
  const body = part("inspector-body");
  let model: InspectorModel | undefined;
  let selected: Element | undefined;
  let panel: [number, number] = [0, 0];
  const placePanel = (offset: [number, number]) => {
    panel = offset;
    inspector.style.transform = `translate(${offset[0]}px, ${offset[1]}px)`;
  };
  /**
   * Moves the panel to `offset`, clamped to the free space around its resting place (bottom
   * left) inside the Explorer. Measured each time, since the panel's height changes with what it
   * shows and its resting place is anchored at the bottom.
   */
  const keepPanel = (offset: [number, number]) =>
    placePanel(
      clampOffset(offset, {
        left: inspector.offsetLeft,
        right: root.clientWidth - inspector.offsetLeft - inspector.offsetWidth,
        up: inspector.offsetTop,
        down: root.clientHeight - inspector.offsetTop - inspector.offsetHeight,
      }),
    );
  const clearSelection = () => {
    selected?.classList.remove("selected");
    selected = undefined;
    body.replaceChildren(
      Object.assign(document.createElement("p"), {
        textContent: "Select a material or recipe.",
      }),
    );
  };
  /**
   * The selected node's artwork, when it has that capability (#1521): its image with the caption
   * below, or the caption alone. An image that fails to load is removed and the caption stays.
   */
  const artworkOf = ({ artwork }: { artwork?: DescribedArtwork }) => {
    if (!artwork) return [];
    const figure = Object.assign(document.createElement("figure"), {
      className: "alchemy-inspector-artwork",
    });
    if (artwork.icon) {
      const image = Object.assign(document.createElement("img"), {
        src: artwork.icon.url,
        alt: artwork.icon.alt,
      });
      image.addEventListener("error", () => image.remove(), { once: true });
      figure.append(image);
    }
    figure.append(
      Object.assign(document.createElement("figcaption"), { textContent: artwork.label }),
    );
    return [figure];
  };
  const select = (target: EventTarget | null) => {
    const found = model && inspectNode(model, target);
    if (!found) return false;
    selected?.classList.remove("selected");
    selected = found.node;
    selected.classList.add("selected");
    const title = Object.assign(document.createElement("h2"), {
      textContent: found.description.title,
    });
    const list = document.createElement("dl");
    for (const [label, value] of found.description.rows)
      list.append(
        Object.assign(document.createElement("dt"), { textContent: label }),
        Object.assign(document.createElement("dd"), { textContent: value }),
      );
    body.replaceChildren(title, ...artworkOf(found.description), list);
    // The selected node's detail page, when it has one (#1525; "Selection" in the doc).
    if (found.address) {
      const open = Object.assign(document.createElement("a"), {
        textContent: "Open details",
        href: routeHref(new URL(window.location.href), {
          address: found.address,
          depth: defaultExploreDepth,
        }),
      });
      open.setAttribute(detailLinks.open, "");
      body.append(open);
    }
    // New contents change the panel's height: keep it inside the Explorer (Codex, #1537).
    keepPanel(panel);
    playSfx("ui.click");
    return true;
  };
  const panelGesture = new Gesture(
    part("inspector-header"),
    {
      onDrag({ offset }: { offset: [number, number] }) {
        keepPanel(offset);
      },
    },
    { drag: { from: () => panel, pointer: { capture: true } } },
  );

  // A press on a node selects it only when use-gesture reports a tap, so a pan never selects.
  // Pointer capture retargets later events to the viewport, so the pressed node is noted here.
  let pressed: EventTarget | null = null;
  const notePress = (event: PointerEvent) => (pressed = event.target);
  viewport.addEventListener("pointerdown", notePress, true);
  const controls = graphViewControls(view, apply, () => playSfx("view.zoom"), viewportOf(viewport));
  const gesture = new Gesture(
    viewport,
    {
      ...controls,
      onDrag(state: { delta: [number, number]; tap: boolean }) {
        if (state.tap) select(pressed);
        else controls.onDrag(state);
      },
    },
    {
      drag: { filterTaps: true, pointer: { capture: true } },
      wheel: { eventOptions: { passive: false } },
    },
  );
  const preventScroll = (event: WheelEvent) => event.preventDefault();
  viewport.addEventListener("wheel", preventScroll, { passive: false });
  const activate = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (select(event.target)) event.preventDefault();
  };
  viewport.addEventListener("keydown", activate);

  // The detail page (doc/alchemy-explorer.md, "Routes and navigation"): an overlay drawn from the
  // URL, so the graph's SVG and viewport stay as they were underneath it.
  const detail = part("detail");
  let providers: ExplorableProviders | undefined;
  const route = () => {
    const url = new URL(window.location.href);
    const wanted = routeOf(url);
    detail.hidden = !wanted || !providers;
    if (!wanted || !providers) return detail.replaceChildren();
    const href = (address: Parameters<typeof explore>[0]) =>
      routeHref(url, { address, depth: wanted.depth });
    detail.innerHTML = renderExplored(
      explore(wanted.address, wanted.depth, providers),
      href,
      routeHref(url, undefined),
    );
    detail.scrollTop = 0;
  };
  /** Each kind of page link: its attribute and the sound it plays when followed. */
  const followable = [
    { attribute: detailLinks.open, play: () => playSfx("ui.click") },
    { attribute: detailLinks.graph, play: () => playSfx("ui.back") },
  ];
  const follow = (event: MouseEvent) => {
    // A modified or non-primary click keeps the browser's own handling (a new tab, say).
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    for (const { attribute, play } of followable) {
      const link = (event.target as Element).closest?.<HTMLAnchorElement>(`a[${attribute}]`);
      if (!link) continue;
      event.preventDefault();
      history.pushState(history.state, "", link.href);
      route();
      play();
      return;
    }
  };
  detail.addEventListener("click", follow);
  body.addEventListener("click", follow);
  // An icon that fails to load is removed and its title or square's name stays (#1536, #1524).
  // Load errors don't bubble, so the page and the graph listen while they are captured.
  const dropBroken = (event: Event) => {
    if (event.target instanceof HTMLImageElement || event.target instanceof SVGImageElement)
      event.target.remove();
  };
  detail.addEventListener("error", dropBroken, true);
  viewport.addEventListener("error", dropBroken, true);

  // A load that finishes after the panel was hidden or shown again draws nothing.
  let showing = 0;
  return {
    show(config) {
      const shown = ++showing;
      part<HTMLAnchorElement>("back").href = modeLink(
        gameModeFor(config.backTo),
        window.location.href,
      ).href;
      root.hidden = false;
      // Back and forward re-render from the URL while the panel is shown.
      window.addEventListener("popstate", route);
      part("summary").textContent = `Loading the ${config.catalogue} catalogue…`;
      viewport.replaceChildren();
      model = undefined;
      providers = undefined;
      route();
      clearSelection();
      placePanel([0, 0]);
      loadMaterialDefinitions(config.catalogue).then(
        ({ catalogue, definitions }) => {
          if (shown !== showing) return;
          const {
            graph,
            depths,
            summary,
            inspector: loaded,
            explorable,
          } = explorerView(
            catalogue,
            config.cutoff,
            definitions,
            artworkPromptsFor(config.catalogue),
          );
          model = loaded;
          providers = buildProviders(explorable);
          const layout = layoutRecipeGraph(graph, depths);
          part("summary").textContent = summary;
          viewport.innerHTML = renderRecipeGraph(layout, (id) => loaded.icons.get(id));
          Object.assign(view, fitView(layout.width, viewport.clientWidth));
          apply();
          route();
        },
        (error: unknown) => {
          if (shown !== showing) return;
          part("summary").textContent = error instanceof Error ? error.message : String(error);
        },
      );
    },
    hide() {
      showing++;
      window.removeEventListener("popstate", route);
      root.hidden = true;
    },
    dispose() {
      showing++;
      gesture.destroy();
      panelGesture.destroy();
      viewport.removeEventListener("wheel", preventScroll);
      viewport.removeEventListener("pointerdown", notePress, true);
      viewport.removeEventListener("keydown", activate);
      detail.removeEventListener("click", follow);
      body.removeEventListener("click", follow);
      detail.removeEventListener("error", dropBroken, true);
      viewport.removeEventListener("error", dropBroken, true);
      window.removeEventListener("popstate", route);
      root.remove();
    },
  };
}
