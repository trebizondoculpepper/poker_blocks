/**
 * The Alchemy Explorer (#1502; doc/alchemy-explorer.md, "Scene trait, lifecycle and mode"): a
 * developer panel that loads a configured catalogue source, applies the configured generation
 * cutoff and draws the recipe graph with pan and zoom. It owns its DOM, SVG and gesture binding
 * and owns no run state. Built only while shown (src/main.ts wraps it in `lazyRoom`), so hiding
 * disposes everything. Developer-only: production never imports it.
 */
import { Gesture } from "@use-gesture/vanilla";
import { loadCatalogue } from "../../alchemy/catalogue-sources";
import { generationDepths, withinCutoff } from "../../alchemy/generation";
import { buildRecipeGraph, subgraph, type RecipeGraph } from "../../alchemy/graph";
import { layoutRecipeGraph } from "../../alchemy/layout";
import type { Catalogue } from "../../alchemy/records";
import { playSfx } from "../../audio/sfx";
import { gameModeFor, modeLink, type SceneTraits } from "../../game-modes";
import { renderRecipeGraph } from "./render";
import { fitView, graphViewControls, viewportOf, type GraphView } from "./view";
import "./alchemy-explorer.css";

export type AlchemyExplorerConfig = SceneTraits["devAlchemyExplorer"];
export type AlchemyExplorer = {
  show(config: AlchemyExplorerConfig): void;
  hide(): void;
  dispose(): void;
};

/** What the panel shows for a catalogue: the graph to draw and the summary line above it. */
export function explorerView(
  catalogue: Catalogue,
  cutoff: number | undefined,
): { graph: RecipeGraph; depths: ReturnType<typeof generationDepths>; summary: string } {
  const whole = buildRecipeGraph(catalogue);
  const depths = generationDepths(whole, catalogue.starters);
  const total = `${whole.elements.length} elements, ${whole.recipes.length} recipes`;
  if (cutoff === undefined) return { graph: whole, depths, summary: `Whole graph: ${total}` };
  const { elements, recipes, counts } = withinCutoff(whole, depths, cutoff);
  return {
    graph: subgraph(whole, elements, recipes),
    depths,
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
    <div class="alchemy-explorer-viewport" data-explorer="viewport"></div>`;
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
  const gesture = new Gesture(
    viewport,
    graphViewControls(view, apply, () => playSfx("view.zoom"), viewportOf(viewport)),
    { drag: { pointer: { capture: true } }, wheel: { eventOptions: { passive: false } } },
  );
  const preventScroll = (event: WheelEvent) => event.preventDefault();
  viewport.addEventListener("wheel", preventScroll, { passive: false });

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
      part("summary").textContent = `Loading the ${config.catalogue} catalogue…`;
      viewport.replaceChildren();
      loadCatalogue(config.catalogue).then(
        (catalogue) => {
          if (shown !== showing) return;
          const { graph, depths, summary } = explorerView(catalogue, config.cutoff);
          const layout = layoutRecipeGraph(graph, depths);
          part("summary").textContent = summary;
          viewport.innerHTML = renderRecipeGraph(layout);
          Object.assign(view, fitView(layout.width, viewport.clientWidth));
          apply();
        },
        (error: unknown) => {
          if (shown !== showing) return;
          part("summary").textContent = error instanceof Error ? error.message : String(error);
        },
      );
    },
    hide() {
      showing++;
      root.hidden = true;
    },
    dispose() {
      showing++;
      gesture.destroy();
      viewport.removeEventListener("wheel", preventScroll);
      root.remove();
    },
  };
}
