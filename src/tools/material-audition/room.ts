/**
 * Dev Zero: the single-block material audition (#1562; doc/alchemy-poker.md, "Dev Zero:
 * single-block material audition"). Material, rank and suit dropdowns choose one card, drawn as
 * the table draws it, turning slowly. The materials are the configured catalogue's, installed by
 * the mode's `alchemyMaterials` trait before it opens. Built on show and disposed on hide
 * (`lazyRoom`), so a hidden room holds no WebGL context.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { playSfx } from "../../audio/sfx";
import { blockFaceArt } from "../../block-presentation";
import { cardLook } from "../../card-look";
import { gameModeFor, modeLink, type SceneTraits } from "../../game-modes";
import { createBlockAppearance, setReflectionEnvironment } from "../../visual/block-appearance";
import { createPrepassContext } from "../../visual/appearance-prepass";
import { loadMaterialDefinitions } from "../../alchemy/catalogue-sources";
import { generationDepths, withinCutoff } from "../../alchemy/generation";
import { buildRecipeGraph } from "../../alchemy/graph";
import { alchemyPlayfieldId } from "../../alchemy/playfield-materials";
import { createPreviewRotation } from "../preview-rotation";
import {
  auditionCard,
  choose,
  initialSelection,
  rankAndSuitOptions,
  type AuditionOption,
  type AuditionSelection,
} from "./selection";
import "./material-audition.css";

export type MaterialAudition = {
  show(config: SceneTraits["devMaterialAudition"]): void;
  hide(): void;
  dispose(): void;
};

/** The configured catalogue's materials within its cutoff, as playfield ids and display names. */
export async function auditionMaterials(
  catalogue: string,
  cutoff: number,
): Promise<AuditionOption[]> {
  const { catalogue: loaded, definitions } = await loadMaterialDefinitions(catalogue);
  const graph = buildRecipeGraph(loaded);
  const kept = new Set(
    withinCutoff(graph, generationDepths(graph, loaded.starters), cutoff).elements,
  );
  return definitions
    .filter(({ identity }) => kept.has(identity.id))
    .map(({ identity }) => ({
      value: alchemyPlayfieldId(catalogue, identity.id),
      label: identity.name,
    }));
}

/** The slow turntable: radians per second. */
const turntable = 0.35;

export function createMaterialAudition(host: HTMLElement): MaterialAudition {
  const root = document.createElement("section");
  root.className = "material-audition";
  root.hidden = true;
  root.innerHTML = `
    <header class="material-audition-header">
      <a class="material-audition-back" data-audition="back">Back to the game</a>
      <h1>Material audition</h1>
      <p class="material-audition-status" data-audition="status" role="status"></p>
    </header>
    <form class="material-audition-controls" data-audition="controls">
      <label>Material <select data-audition="material"></select></label>
      <label>Rank <select data-audition="rank"></select></label>
      <label>Suit <select data-audition="suit"></select></label>
    </form>
    <div class="material-audition-preview" data-audition="preview"></div>`;
  host.append(root);
  const part = <T extends HTMLElement>(name: string) =>
    root.querySelector<T>(`[data-audition="${name}"]`)!;
  part("back").addEventListener("click", () => playSfx("ui.back"));

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(420, 420);
  part("preview").append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff4e6, 0x3a3226, 2));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(3, 6, 5);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  camera.position.set(0, 1.6, 6.2);
  camera.lookAt(0, 0, 0);
  const environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04);
  const prepasses = createPrepassContext();
  const rotation = createPreviewRotation(
    { turntable },
    { turn: () => playSfx("view.rotate"), click: () => playSfx("ui.click") },
    camera,
  );
  const unmountRotation = rotation.mount(part("preview"));

  let shown: { cube: THREE.Mesh; release(): void } | null = null;
  let frame = 0;
  let lastTime: number | null = null;
  let selection: AuditionSelection | null = null;

  function release(): void {
    if (!shown) return;
    scene.remove(shown.cube);
    shown.release();
    shown = null;
  }

  /** Draw the selected card exactly as the table does: its face art, from its look. */
  function draw(current: AuditionSelection): void {
    release();
    const card = auditionCard(current);
    const look = cardLook(card);
    const appearance = createBlockAppearance(
      blockFaceArt(card, {
        face: look.cardFace,
        artwork: look.cardArtwork?.paint,
        caption: look.cardArtwork?.caption,
        bonus: null,
      }),
      look,
      2.2,
    );
    const cube = new THREE.Mesh(
      appearance.geometry,
      appearance.boardMaterials ?? appearance.materials,
    );
    for (const extra of appearance.extras ?? []) cube.add(extra);
    const releasePrepasses = prepasses.require(appearance.prepasses ?? []);
    scene.add(cube);
    shown = {
      cube,
      release() {
        releasePrepasses();
        appearance.geometry.dispose();
        appearance.textures.forEach((texture) => texture.dispose());
        new Set([...appearance.materials, ...(appearance.boardMaterials ?? [])]).forEach(
          (material) => material.dispose(),
        );
        for (const extra of appearance.extras ?? [])
          ([] as THREE.Material[]).concat(extra.material).forEach((m) => m.dispose());
      },
    };
  }

  function spin(time: number): void {
    const seconds = lastTime === null ? 0 : Math.min((time - lastTime) / 1000, 0.1);
    lastTime = time;
    rotation.update(seconds, shown?.cube ?? null);
    prepasses.render({
      renderer,
      scene,
      camera,
      hide: scene,
      delta: seconds,
      reducedMotion: false,
    });
    renderer.render(scene, camera);
    frame = requestAnimationFrame(spin);
  }

  function fill(select: HTMLSelectElement, options: readonly AuditionOption[], value: string) {
    select.replaceChildren(
      ...options.map(({ value: optionValue, label }) => new Option(label, optionValue)),
    );
    select.value = value;
  }

  const choices = ["material", "rank", "suit"] as const;
  for (const choice of choices)
    part<HTMLSelectElement>(choice).addEventListener("change", (event) => {
      if (!selection) return;
      selection = choose(selection, choice, (event.target as HTMLSelectElement).value);
      playSfx("ui.click");
      draw(selection);
    });

  return {
    show({ catalogue, cutoff, backTo }) {
      part<HTMLAnchorElement>("back").href = modeLink(
        gameModeFor(backTo),
        window.location.href,
      ).href;
      setReflectionEnvironment(environment.texture);
      root.hidden = false;
      lastTime = null;
      frame = requestAnimationFrame(spin);
      part("status").textContent = "Loading materials…";
      void auditionMaterials(catalogue, cutoff).then(
        (materials) => {
          const { ranks, suits } = rankAndSuitOptions();
          selection = initialSelection(materials, ranks, suits);
          fill(part("material"), materials, selection.material);
          fill(part("rank"), ranks, selection.rank);
          fill(part("suit"), suits, selection.suit);
          part("status").textContent = `${materials.length} materials`;
          draw(selection);
        },
        (error: unknown) => {
          part("status").textContent = error instanceof Error ? error.message : String(error);
        },
      );
    },
    hide() {
      root.hidden = true;
      cancelAnimationFrame(frame);
    },
    dispose() {
      cancelAnimationFrame(frame);
      unmountRotation();
      release();
      prepasses.dispose();
      environment.dispose();
      renderer.dispose();
      // Release the WebGL context itself: a page may hold only so many (#1365).
      renderer.forceContextLoss();
      root.remove();
    },
  };
}
