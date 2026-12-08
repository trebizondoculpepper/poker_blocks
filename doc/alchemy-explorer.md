# Alchemy Explorer: recipe graph architecture (#1503)

The first Alchemy milestone is a developer tool, not gameplay: an HTML dev mode that draws the element-and-recipe catalogue as a directed graph. This page is the architecture that the implementation tickets cite. It covers the catalogue boundary, the element and recipe records, the pure graph projection, generation depth and its cutoff, layout and rendering, and the lifecycle-owned scene trait that mounts the panel. Every part follows "No special cases" in [AGENTS.md](../AGENTS.md) and the scene/trait model in [game-architecture.md](game-architecture.md#modes-scenes-and-traits).

| Ticket | Delivers                                                           | Section                                                                                                          |
| ------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| #1497  | Raw catalogue acquisition (Git-ignored, provenance recorded)       | [Catalogue boundary](#catalogue-boundary)                                                                        |
| #1498  | Validation, normalization and the shipping decision                | [Catalogue boundary](#catalogue-boundary), [Records](#element-and-recipe-records)                                |
| #1500  | Records and the pure graph projection, verified on the fixture     | [Records](#element-and-recipe-records), [Graph projection](#graph-projection), [Fixture](#the-fixture)           |
| #1501  | Generation depth and the configurable cutoff                       | [Generation depth and cutoff](#generation-depth-and-cutoff)                                                      |
| #1502  | The Explorer dev mode: layout, renderer, panel, pan and zoom       | [Layout and rendering](#layout-and-rendering), [Scene trait and lifecycle](#scene-trait-lifecycle-and-mode)      |
| #1518  | Derived base score, primary recipe and the node inspector          | [Material metadata](#derived-material-metadata-base-score-and-primary-recipe), [Node inspector](#node-inspector) |
| #1520  | Material definitions: identity and default block artwork           | [Material definitions and artwork](#material-definitions-and-artwork)                                            |
| #1527  | The shared Explorable capability, traversal and detail-page routes | [Explorable objects and detail pages](#explorable-objects-and-detail-pages)                                      |
| #1540  | Shared icon resolution and catalogue-scoped artwork configuration  | [Shared icon resolution](#shared-icon-resolution-and-catalogue-scoped-artwork)                                   |
| #1542  | Artwork prompts on developer material pages                        | [Artwork prompts on material pages](#artwork-prompts-on-material-pages)                                          |

**Out of scope for this milestone:** gameplay, element sprites (#1499) and any production build. Base score and the node inspector were added by #1518; base score's effect on game scoring is still outside this page. These need their own design and documentation before implementation.

## Evidence

A source audit of `main` at **1e70121** (3 Dec 2026). The patterns this design reuses, and where they live:

- **Dev scenes are plain scene definitions with no traits of their own.** `sceneDefinitions` in `src/game-modes.ts` adds `balance-editor`, `object-browser`, `profiler` and other tool scenes only under `import.meta.env.DEV`, each as `{ name, traits: {} }`. A dev mode then adds the tool's trait to that scene through `composeScenes` (for example `dev9`: `{ scenes: ["object-browser"], traits: { devObjectBrowser: { backTo: "game" } } }`, with `startScene: "object-browser"` and `traits.onLoad: "scene"`, so a page load opens the tool without creating a run).
- **A tool's scene trait only shows and hides a service.** `src/scene-behaviours.ts` registers `devObjectBrowser` and `devShopBalanceEditor` as `enter: services.<tool>.show(config)` and `exit: services.<tool>.hide()`. The trait types live on `SceneTraits` in `src/game-modes.ts`, and the service types on the scene-trait context in `src/scene-behaviours.ts` (`Pick<ShopBalanceEditor, "show" | "hide">`).
- **`main.ts` only wires the tool, behind the dev build boundary.** `src/main.ts` builds each tool with a dynamic `import()` under `import.meta.env.DEV`, gives production a no-op `{ show() {}, hide() {}, dispose() {} }`, passes it into the scene-trait services and disposes it on teardown. It holds no tool logic.
- **A tool built only while shown.** `lazyRoom` in `src/tools/lazy-room.ts` (#1365) builds a room on its first `show`, then on `hide` hides and disposes it and drops the instance. It knows nothing about which room it wraps. `main.ts` already uses it for the object browser, block designer and other rooms.
- **Leaving a start-scene tool.** The object browser and balance editor are their mode's start scene, so there is no scene below to pop to. They leave through a header link to another mode, built with `modeLink(gameModeFor(backTo), …)` (`src/tools/object-browser.ts`, `src/tools/shop-balance-editor.ts`), and play `ui.back`. The scene stack's navigation actions (`back`, `resume` in `standardNavigation`, `src/game-modes.ts`) pop a pushed scene. `keyAction { key, action, sfx }` (`src/scene-behaviours.ts`) dispatches a configured action for a key.
- **Pan and zoom go through use-gesture.** `@use-gesture/vanilla` 10.3.1 is a dependency (`package.json`). `src/tools/crystal-comparison/view-controls.ts` uses it for drag, wheel and pinch on a tool's own element, with `wheelZoom` from `src/view-zoom.ts` and the `view.zoom` sound. "Input" in [game-architecture.md](game-architecture.md#input-284-epic-271) requires use-gesture for pinch, wheel and board drag rather than hand-written handlers.
- **Registries are keyed by name.** `Registry<T>` (`src/core/registry.ts`) refuses duplicate names and unknown lookups, which is how configuration names select behavior.

**Why these cover the Explorer.** The Explorer has the same shape as the object browser: a developer-only HTML surface that owns no run state, opens as its mode's start scene and is left through a link. So it reuses that composition unchanged: a dev scene definition, a dev mode, a `dev`-prefixed scene trait that shows and hides a service, a `lazyRoom`-wrapped service wired in `main.ts`, and use-gesture for input. It needs no new lifecycle hook, no new service kind and no new navigation action. The one new thing is the pure model (records, graph, depth and layout), which has no runtime dependencies and lives in its own module.

**Not verified.** The real catalogue's size and shape are unknown until #1497 and #1498 land, so the layout's readability at full size is a proposal (see [Layout](#layout-and-rendering)). No performance measurement has been made.

## Catalogue boundary

Three stages, each with one owner:

1. **Raw (#1497).** The acquired file is kept byte for byte, outside Git and outside every build, with its source URL, upstream revision and SHA-256 recorded. #1497 fixes its location and the acquisition procedure. No code under `src/` imports it.
2. **Normalized (#1498).** A pure normalizer reads the raw file and writes a normalized catalogue in the record shape below. It also writes a report of duplicates, conflicts, unresolved references, wiki discrepancies, licensing and provenance. Whether the normalized catalogue is committed, and where, is #1498's decision, made with the owner from that report. Until then it is a local, Git-ignored file.
3. **Loaded (#1500 onward).** Code reads a catalogue only through a **catalogue source**: a registry of loaders keyed by source name (`fixture`, and `normalized` once #1498 decides). Every loader returns the same validated records. The Explorer's trait configuration names its source, so moving from the fixture to the real catalogue is a configuration change. Nothing checks which source it got.

Validation happens at load. A catalogue with an unknown element reference, a recipe without exactly two inputs and one output, or a duplicate id is refused as a whole, with a report. It is never silently repaired. Normalization (#1498) is where problems are resolved.

## Element and recipe records

```ts
type ElementId = string; // opaque, stable, assigned by normalization
type RecipeId = string;

type ElementRecord = { id: ElementId; name: string };
type RecipeRecord = { id: RecipeId; inputs: readonly [ElementId, ElementId]; output: ElementId };
type Catalogue = {
  elements: readonly ElementRecord[];
  recipes: readonly RecipeRecord[];
  starters: readonly ElementId[]; // the four generation-zero elements
};
```

- **Ids are opaque handles.** Code uses them to look records up, link graph vertices and display names. No code chooses behavior by an element's id or name.
- **Two unordered input slots, one output.** `inputs` is stored in a canonical order (sorted by id), so `a + b` and `b + a` are the same recipe and normalization can detect duplicates. The order carries no meaning.
- **Repeated ingredients are kept.** `air + air` is `inputs: ["air", "air"]`. The second slot is never dropped.
- **Separate recipes for one output stay separate.** Two records with the same `output` are two recipes, two routes. They are never merged.
- **Starters are catalogue data**, a list on the catalogue. An element has no "is a starter" flag.
- Base score, sprites and any gameplay value are **not** fields here. Base score is derived from the records (see [Material metadata](#derived-material-metadata-base-score-and-primary-recipe)), never stored on them.

## Graph projection

`buildRecipeGraph(catalogue)` is a pure function from a validated catalogue to a directed bipartite graph:

- one **element vertex** per element, carrying its id and name;
- one **recipe junction** per recipe, carrying its id and no name;
- an **input edge** from each distinct input element to the recipe, with `multiplicity: 1 | 2` (2 for a repeated ingredient: one edge, drawn `×2`, rather than two parallel edges);
- one **output edge** from the recipe to its output element.

The graph is immutable and holds no DOM, layout or rendering state. Consumers (depth, layout, tests) read it through plain functions. It is deterministic: the same catalogue gives the same vertex and edge order (catalogue order), so layouts and tests are stable.

## Generation depth and cutoff

`generationDepths(graph, starters)` is a pure derived query (#1501):

- each starter has generation **0**, even if some recipe also produces it;
- a recipe's generation is **max(generation of its two inputs) + 1**, so a repeated ingredient counts once;
- a non-starter element's generation is the **minimum** over the recipes that produce it.

It is computed as a least fixed point: start from the starters and lower generations until nothing changes. A worklist ordered by generation (Knuth's generalization of Dijkstra's algorithm to max-plus rules) does this in one pass. Because only finite generations ever propagate, **cycles** need no special handling: a cycle that some recipe reaches from outside gets its generation through that recipe, and a closed cycle never gets one. An element that never receives a generation is **unreachable**. It is reported explicitly as unreachable, never as infinity, zero or a missing key.

The **cutoff** is configuration (initially 6), not a constant in code. `withinCutoff(graph, depths, cutoff)` keeps every element and recipe whose generation is at most the cutoff. A recipe within the cutoff therefore always produces an output within it. Unreachable elements are outside every cutoff. The query also returns the observed counts that #1501 must report: elements per generation, recipes kept and dropped, and unreachable elements.

Generation is not score. Base score is a separate derived value, defined in the next section.

## Derived material metadata: base score and primary recipe

#1518 adds one more pure derived query. Materials and recipes stay source records. `materialMetadata(graph, starters, depths)` returns a single lookup keyed by element (material) ID:

```ts
type MaterialMetadata =
  | {
      readonly reachable: true;
      readonly generation: number;
      readonly baseScore: number;
      readonly primaryRecipe: RecipeId | undefined; // undefined for a starter
    }
  | { readonly reachable: false };
```

It reuses `generationDepths` for the generation rather than recomputing it, and it lives beside it in `src/alchemy/` with no DOM.

**The agreed rule (owner, on #1518).**

- Each starter (the catalogue's `starters`; Earth, Air, Fire and Water in the real catalogue) has **base score 1** and no primary recipe, even if some recipe also produces it, as with generation.
- For every other reachable material, the **candidate recipes** are those that produce it _and_ attain its minimum generation. A recipe's score is **the sum of its two ingredients' base scores plus one**, counting a repeated ingredient twice (`air + air` scores `1 + 1 + 1 = 3`).
- The **primary recipe** is the candidate with the lowest score. If several candidates tie on score, the one with the lowest recipe ID in ascending code-unit order (`<` on strings) wins. The material's base score is its primary recipe's score.
- **Unreachable** materials have no generation, base score or primary recipe. They are reported as `{ reachable: false }`, never as zero, infinity or a missing key.

**Why this needs no recursion through cycles.** A candidate recipe attains its output's minimum generation _g_, and a recipe's generation is the larger of its inputs' plus one, so both of its ingredients have generation below _g_. Every primary-recipe dependency therefore points strictly down a generation. Evaluating materials in ascending generation order (the order `generationDepths` already discovers them in) means every ingredient's base score is final before any recipe that uses it is scored. A cycle can only add recipes of higher generation, which are never candidates, so cycles need no special case and nothing recurses. On the fixture, `stone + steam → spring, spring + water → stone` does not change stone: its candidate is `pressure + earth` (generation 2), and `spring + water` has generation 4.

**Independent values.** Generation and base score are separate. Neither is derived from the other, and a material with a higher generation can have a lower base score than another. The lookup is computed over the whole graph, not the cutoff subset, so a material's values do not change with the cutoff. Because a primary recipe always attains its output's generation, a material within the cutoff always has its primary recipe within the cutoff too.

**Scope.** This defines the value and how the Explorer shows it. How base score affects game scoring, and which recipe wins when several match on the board (see [Alchemy Poker](alchemy-poker.md)), are outside this change.

**Fixture values.** water, fire, earth and air 1; steam 3 (water + fire; lava + water would score 5 and has generation 2, so it is not a candidate); lava 3; pressure 3 (air + air); stone 5 (pressure + earth); spring 9 (stone + steam); ghost unreachable.

## Node inspector

The Explorer shows a selected node's details in one **inspector** panel.

- **Selection.** Clicking a material square or a recipe diamond selects it. Each node is focusable (`tabindex="0"`, with an accessible label naming the material, or the recipe's ingredients and output), and Enter or Space on a focused node selects it. Selection plays `ui.click`. A drag that pans the graph never selects: a press is a selection only when use-gesture reports it as a tap (`filterTaps`), so a pan that starts on a node only pans. The selected node is highlighted; selecting another node moves the highlight.
- **Material details.** Display name, ID, generation, base score and the primary recipe (its two ingredients, with `×2` for a repeated one). A starter shows "starter" in place of a primary recipe. An unreachable material shows "unreachable" explicitly for generation and base score. Nothing is left blank.
- **Recipe details.** The recipe ID, both ingredients (a repeated ingredient shown as `×2`, never dropped), its output and its generation.
- **Position and dragging.** The inspector starts at the bottom-left corner of the Explorer. Dragging its header moves it, clamped inside the Explorer. It is a sibling of the graph viewport, not inside it, with its own use-gesture binding on the header, so dragging it does not pan the graph and panning or zooming the graph does not move it.
- **Ownership and lifecycle.** The inspector is part of the panel in `src/tools/alchemy-explorer/`. The panel creates it, holds the selection, and builds its own gesture binding and listeners. They are destroyed with the panel, so after `exit` (`hide` disposes the `lazyRoom` instance) nothing remains, and the next `show` starts with nothing selected and the inspector back at bottom left. The inspector reads only the derived metadata lookup and the graph. It computes nothing itself, and the renderer stays free of scoring. The trait's configuration is unchanged.
- **Verification.** Select a starter, a material with several recipes, a repeated-ingredient product, a material on a cycle and a recipe, through the normal dev-room entry point; check the inspector drags without panning, a pan on a node does not select it, and the values match the fixture values above.

## Material definitions and artwork

#1520 defines the prototype's material definition and how its block artwork is configured, before either is implemented. The Explorer and the playable mode ([Alchemy Poker](alchemy-poker.md#material-catalogue-and-recipe-records)) read the same definitions.

**Evidence (source audit of `main` at ba3bc73).**

- The catalogue's element records are `{ id, name }` only (`ElementRecord`, `src/alchemy/records.ts`), loaded through `catalogueSources` (`src/alchemy/catalogue-sources.ts`). The real catalogue is Git-ignored (#1498), so committed data such as artwork cannot be stored in it.
- Block faces are painted by a `FaceArt` provider, `{ seed, paint(g, pen) }`, passed to `createBlockAppearance` (`src/visual/face-art.ts`; [game-architecture.md, "Block faces"](game-architecture.md#block-faces-292-epic-291)). The renderer never knows what the art is, and the same art is painted on every face the block's material paints. `textFaceArt` and `cardFaceArt` already work this way.
- Registered handlers chosen by a configured name are the pattern for varied artwork: `cardFaces` (`src/visual/face-art.ts`) and `faceMotifs` (`src/visual/motif-face-art.ts`, `{ handler, config }`).
- Assets that must load before canvas painting already exist: material `lettering` fonts are loaded before any face is painted ("Block writing (#293)" in game-architecture.md). Bundled files are found with `import.meta.glob`, as `catalogueSources` does.

**The definition.** One TypeScript type for every material, composed of capabilities:

```ts
type MaterialIdentity = { readonly id: ElementId; readonly name: string }; // stable lowercase id
type MaterialArtwork = { readonly provider: string; readonly config: unknown }; // a registered artwork provider
type AlchemyMaterialDefinition = {
  readonly identity: MaterialIdentity;
  readonly artwork?: MaterialArtwork; // omitted: no artwork (see below)
};
```

- **Identity** is the catalogue's element record. Its `id` is the stable, lowercase, opaque handle the recipes, the card's current material and every other consumer use. Its `name` is the display name.
- **Artwork** names a provider in a registry, `materialArtworkProviders` (keyed by provider name, never by material), and gives it configuration. A provider turns its configuration into a `FaceArt`. Nothing checks a material's id to decide how it looks.
- **Further capabilities** (the scoring, utility and economic traits Alchemy Poker plans) are added to the same type later, each with its own design. They are not part of the prototype.

**Default artwork: one image on all six faces.** The first provider, `image`, takes `{ asset: <asset key> }`. Its `FaceArt` paints that one image centred on the face, fitted to the face with its aspect ratio kept and its transparency preserved, and the block appearance paints it on all six faces, as it does for any face art. Its `seed` is the material id, so the base appearance's noise is stable. A later provider can take a different asset per face. That is a new registered provider with its own configuration, and it is outside the prototype.

**Assets.** Artwork files are committed under `src/assets/alchemy/` and found by one `import.meta.glob` of that folder. An **asset key** is the file's name without extension. A definition names its asset by key, so the mapping from material to image lives on the material's own definition. Because `paint` is synchronous, the images a loaded set of definitions references are decoded when the definitions are loaded, before anything is painted, as fonts are. A missing asset key refuses the definitions at load, with the other validation problems, rather than painting nothing silently. Provenance for generated assets is recorded beside them by the ticket that adds them (#1522).

**Where definitions come from.** The catalogue keeps supplying identity, so its licensing boundary (#1498) is unchanged. Committed **material configuration** supplies every other capability: a list of entries, each naming the material id it configures and the capabilities it adds (`{ id, artwork }`). Loading composes each element record with its configuration entry into one `AlchemyMaterialDefinition`, and consumers read only the composed definitions. The configuration is the material's definition data split from its licensed identity, not a table that code consults by kind: no code looks a material up in it to choose behaviour. An entry for an id the catalogue lacks, or two entries for one id, is a load error. A material with no entry has identity only.

**Materials without artwork.** A definition without `artwork` is valid. Each consumer shows an explicit empty state: the Explorer inspector says the material has no artwork (#1521), and the graph keeps a labelled square (#1524). How the playable mode draws a block whose material has no artwork is part of its own design (#1506).

**Ownership and lifecycle.**

| Piece                                                                    | Where                         | Owns                                               |
| ------------------------------------------------------------------------ | ----------------------------- | -------------------------------------------------- |
| `AlchemyMaterialDefinition`, material configuration, composition at load | `src/alchemy/` (pure, no DOM) | the definitions and their validation               |
| `materialArtworkProviders` and the `image` provider                      | `src/visual/`                 | turning artwork configuration into `FaceArt`       |
| Image assets and the asset glob                                          | `src/assets/alchemy/`         | the files; decoded once per load, shared read-only |

Decoded images are shared, immutable inputs. Each block still builds its own face textures from its art, as the block-faces section requires, so nothing is cached by material.

**Extended by #1540.** The provider interface, the shared asset lookup, icons and per-catalogue configuration are in [Shared icon resolution and catalogue-scoped artwork](#shared-icon-resolution-and-catalogue-scoped-artwork).

**Out of scope.** Per-face images, animated artwork, how a card's rank and suit are printed alongside the material image in the playable mode (#1506), and any change to the existing Poker Blocks `MaterialDefinition`. Earth and Mud refinements stay with #1499.

## Shared icon resolution and catalogue-scoped artwork

#1540 extends [Material definitions and artwork](#material-definitions-and-artwork) (#1520) and [Explorable objects and detail pages](#explorable-objects-and-detail-pages) (#1527). It answers the design-review questions on #1524 and #1536. #1541 implements it. The graph squares (#1524), the inspector (#1521) and the detail pages (#1536) each render through it in their own tickets.

**Evidence (source audit of `main` at d09e779).**

- Bundled files are resolved to browser URLs with one eager `import.meta.glob(..., { query: "?url", import: "default" })` keyed by file name: sound samples (`urlByFile`, `src/audio/sfx-providers.ts`) and music loops (`src/audio/music-catalog.ts`). Vite fingerprints and serves those URLs in development and in the build. An HTML `<img src>` and an SVG `<image href>` both accept such a URL.
- `FaceArt.paint` is synchronous (`src/visual/face-art.ts`). Anything it draws must already be decoded, which is why #1520 decodes a definition set's images at load.
- Catalogues are only reached through `catalogueSources`, by source name, and validated whole (`loadCatalogue`, `src/alchemy/catalogue-sources.ts`). The `fixture` source is what tests and CI load. The `normalized` source is a Git-ignored local file (#1498). Both are registered in the same file, and nothing checks which source is loaded.
- The Explorer's SVG renderer (`src/tools/alchemy-explorer/render.ts`) and the detail page renderer (`renderExplored`, `src/tools/alchemy-explorer/explorable.ts`, #1528) produce escaped markup from data they are given. Neither knows the catalogue or the materials.
- No code yet implements `AlchemyMaterialDefinition`, material configuration, `materialArtworkProviders` or `src/assets/alchemy/` (#1541 does).

**Icon is the artwork capability.** For now a material's icon is its #1520 `artwork`, and no separate Icon trait exists. A consumer that shows a small picture of a material asks the material's artwork for its icon. If recipes or other records later need icons of their own, that is a new capability with its own design.

**One asset lookup.** `src/alchemy/assets.ts` owns the only glob of `src/assets/alchemy/`, eager and with `?url`, keyed by asset key (the file name without extension). It offers:

```ts
type AlchemyAsset = { readonly key: string; readonly url: string }; // url: browser-consumable
function alchemyAsset(key: string): AlchemyAsset | undefined; // undefined: no such file
function decodeAlchemyAssets(
  keys: readonly string[],
): Promise<ReadonlyMap<string, CanvasImageSource>>;
```

- **SVG and HTML** consumers use `url` directly. The graph uses `<image href>`, and the inspector and detail pages use `<img src>`.
- **Cube faces** use the `FaceArt` that the `image` provider builds from the decoded image. `decodeAlchemyAssets` decodes each key once per load, from the same URL, and the decoded images are shared read-only as #1520 requires. No consumer resolves an asset key any other way.

**What a provider exposes.** A registered artwork provider in `materialArtworkProviders` offers two things, both read from its own configuration and never from a material's id:

```ts
type MaterialArtworkProvider = {
  assets(config: unknown): readonly string[]; // the asset keys it uses: validated and decoded at load
  icon(config: unknown): string | undefined; // the asset key that stands for the material in 2D
  faceArt(config: unknown, images: ReadonlyMap<string, CanvasImageSource>, seed: string): FaceArt;
};
```

The `image` provider (`{ asset }`) returns `[asset]`, `asset` and its one-image `FaceArt`. A shared query, `materialIcon(definition)`, gives a definition's icon as an `AlchemyAsset`, or `undefined` when the material has no artwork or its provider offers no icon. Every 2D consumer reads that query, so none of them knows which provider drew the art.

**Explorable icons.** `ExplorableEntry` gains one optional field:

```ts
type ExplorableEntry = {
  // title, fields, links as before
  readonly icon?: { readonly url: string; readonly alt: string };
};
```

The provider that describes the object sets it. The material provider (#1525, with icons from #1536) sets it from `materialIcon`. The recipe provider sets none. The generic renderer draws an icon, with its `alt`, next to the title when one is present. It never asks what kind of object the entry is.

**Absent, failed and invalid artwork are different cases.**

- **No artwork, or no icon:** a valid definition. Every consumer keeps its text label (the labelled graph square, the inspector's "no artwork" line, the detail page title).
- **A browser load failure** (a network error or a corrupt file at a valid key): the consumer removes the broken image when it fails to load and keeps the text label. This happens at render time, in each consumer's own markup, and is never an error.
- **An invalid configured asset key** (no file with that key): a load error, as #1520 requires. Loading checks every key a provider's `assets` returns against `alchemyAsset`. A definition set with an unknown key is refused as a whole, listing each problem with the rest of the validation. An invalid key never reaches a page. A test for it belongs to load validation, not to a renderer.

**Configuration is scoped to the loaded catalogue.** Material configuration (#1520's `{ id, artwork }` entries) is registered per catalogue source:

- A source's registration may name its material configuration: `catalogueSources.register(name, { load, materials })`. A source without one has identity-only definitions.
- Loading a source composes its own records with its own configuration, and #1520's strict validation runs on that pair alone. An entry for an id that catalogue lacks, two entries for one id, or an unknown asset key is still a load error.
- So the committed `fixture` source carries a small configuration of its own (test assets mapped to fixture ids, or none) and stays valid without the real catalogue. The `normalized` source carries the configuration for real-catalogue ids, which is committed even though the catalogue itself is Git-ignored. That configuration is checked only when that catalogue is loaded.
- Configuration is data on the source's registration, keyed by material id inside it. Nothing looks it up by source name to choose behaviour.

**Assets from the audition.** The generation-three audition (#1523) produces samples for review, not game assets. Approved files are committed under `src/assets/alchemy/` and mapped in the `normalized` configuration by a later ticket, separately from the audition. #1561 did so for all 23 audition icons, alongside newly generated icons for every other material through generation six (the `catalogue-icons` set); the configuration lives in `src/alchemy/normalized-artwork.ts`. Consumer tests still use fixture or test assets, because the normalized catalogue is not in CI.

**Ownership.**

| Piece                                                            | Where                                            | Owns                                                 |
| ---------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------- |
| `alchemyAsset`, `decodeAlchemyAssets` and the asset glob         | `src/alchemy/assets.ts`                          | key to URL, and decoding once per load               |
| `materialArtworkProviders`, the `image` provider, `materialIcon` | `src/visual/` (provider), `src/alchemy/` (query) | turning configuration into asset keys and `FaceArt`  |
| Per-source material configuration and its validation             | each source's registration, `src/alchemy/`       | composing and validating one catalogue's definitions |
| `ExplorableEntry.icon`                                           | the providers that describe objects              | whether an object shows an icon                      |
| Showing an icon and handling a load failure                      | each consumer's renderer                         | its own markup and text fallback                     |

**Out of scope.** Rendering in the graph, inspector or detail page (#1524, #1521, #1536), committing approved audition assets, per-face or animated artwork, and icons for recipes.

## Explorable objects and detail pages

#1527 defines one shared capability that the material and recipe detail views (#1525, #1526) plug into, and the contract the generic detail page (#1528) renders. Icons on these pages are a follow-up (#1536).

**Evidence (source audit of `main` at fcdefda).**

- The Explorer panel (`src/tools/alchemy-explorer/room.ts`) already owns its DOM, gestures and listeners and disposes them with the panel. `lazyRoom` builds it on `show` and drops it on `hide` ([Scene trait, lifecycle and mode](#scene-trait-lifecycle-and-mode)).
- The node inspector (#1519, `src/tools/alchemy-explorer/inspector.ts`) describes a node through one handler per node attribute (`inspectableNodes`), never by asking a node's kind. It reads only the derived lookup (`materialMetadata`) and `recipeParts`.
- Registries keyed by a handler name are the pattern for open-ended behaviour: `Registry<T>` (`src/core/registry.ts`), `catalogueSources`, `cardFaces`.
- The game writes the URL only with `history.replaceState` (the console in `src/console-host.ts`, restart in `src/game-run-controller.ts`). `modeLink` (`src/game-modes.ts`) rewrites only `mode`, `room` and a mode's restart parameter. No code listens for `popstate`, so the Explorer can own its own query parameters and history entries without colliding with anything.

**An Explorable object** is anything with a stable **address** and a registered **provider**:

```ts
type ExplorableAddress = { readonly provider: string; readonly id: string }; // id: an opaque catalogue ID
type ExplorableLink = {
  readonly label: string; // "Made by", "Used in", "Ingredient", "Product"
  readonly target: ExplorableAddress;
  readonly multiplicity: number; // 2 for a repeated ingredient, never two links
};
type ExplorableEntry = {
  readonly title: string;
  readonly fields: readonly (readonly [label: string, value: string])[];
  readonly links: readonly ExplorableLink[]; // in a stable, provider-defined order
};
type ExplorableProvider = (id: string) => ExplorableEntry | undefined; // undefined: unknown id
```

- **Providers are registered by name** in `explorableProviders`, a registry of factories that build a provider from the Explorer's loaded model (catalogue, graph, derived metadata). The page builds the providers when a catalogue loads and drops them with it. The address's `provider` selects the factory's provider; nothing compares it to a literal or branches on what kind of object it is.
- **Materials and recipes are two providers**, supplied by #1525 and #1526. Material links are its producer recipes ("Made by") and the recipes it is an ingredient of ("Used in"). Recipe links are its ingredient slots ("Ingredient", with multiplicity 2 for a repeated one) and its product ("Product"). Fields come from the derived metadata (#1518). Both read the same model as the inspector. Neither stores anything.
- **IDs stay opaque.** An address is built from catalogue IDs and used only to look the object up, to build a URL and to display.

**Traversal.** `explore(root, depth, providers)` is pure and returns a tree for one page:

- The root is depth 0. Its links lead to depth 1, and their links to depth 2. The default depth is **2**, so a material root shows its recipes at depth 1 and those recipes' materials at depth 2.
- Breadth first, in each entry's link order. Each address is **expanded at most once**, at its first and shallowest appearance. A later reference to it, including a cycle back to the root, is still listed as a link, marked as already shown, and is not expanded again. Objects at the depth limit are listed with their titles but not expanded.
- A link with multiplicity 2 is one link shown `×2`.
- An unknown root (its provider returns `undefined`, or no provider has that name) gives an explicit unknown result: the page says the address is not in the catalogue and offers the way back to the graph. An unknown link target is listed as unknown and not expanded.

The traversal reads providers only, so it is tested with fixture providers and needs no DOM.

**Routes and navigation.**

- **The Explorer panel owns the route.** Its query parameters are `explore=<provider>`, `id=<id>` and an optional `depth`, all URL-encoded. No other code reads or writes them. Without `explore` the panel shows the graph.
- **Opening a link pushes a history entry** (`history.pushState`) with that link's target as the new root, and renders it. The panel listens for `popstate` while it is shown and re-renders from the URL, so browser back and forward work. Opening the page from the URL directly, for example a pasted link, renders the same way when the catalogue has loaded.
- **Return to the graph** pushes the URL without the Explorer's parameters. The detail page is an overlay on the panel: the graph's SVG and its pan and zoom state are kept while a page is open, so the viewport is unchanged on return.
- **Selection.** The inspector (#1519) gains an "Open details" link for the selected node, which opens its page. Double-clicking a node is an optional shortcut that #1525 and #1526 may add. Opening a page plays `ui.click`, and returning plays `ui.back`, reusing existing sounds.
- **Cleanup.** The page's DOM and its `popstate` listener belong to the panel and are removed with it (`hide` disposes the `lazyRoom` instance). Leaving the Explorer through its back link leaves through `modeLink`, which rewrites only `mode`, `room` and the restart parameter. The Explorer's own parameters may stay in the URL, and they are ignored by other modes. No new scene, navigation action or service is added.

**Icons.** `ExplorableEntry` gains an optional `icon`, set by a provider: see [Shared icon resolution](#shared-icon-resolution-and-catalogue-scoped-artwork) (#1540).

**Out of scope.** Icons and artwork on detail pages (#1536), editing, search, and any production use. The renderer (#1528) is generic: it draws an `explore` result and knows no provider.

## Artwork prompts on material pages

#1542 shows, on a material's detail page, the appearance prompt the artwork workflow used for it, so artwork can be judged and re-prompted from the Explorer. It extends [Explorable objects and detail pages](#explorable-objects-and-detail-pages) and reads the prompts that #1522 and #1523 store.

**Evidence (source audit of `main` after #1558).**

- Prompts are stored once, in project-side artwork sets: `scripts/alchemy-art/<set>.json`, each with `materials: { <material id>: { prompt, seed } }` (`first-set` and `catalogue-icons` for icons generated into `src/assets/alchemy/`, `generation-3-audition` for the audition, whose approved files were copied there by #1561). `scripts/generate-alchemy-art.ts` sends `prompt` plus the set's shared style suffix, and records the full request beside the files in `provenance.json`.
- The material provider (`src/tools/alchemy-explorer/material-explorable.ts`) builds a page's `fields` as label and value pairs, and the generic renderer draws whatever fields it gets without knowing the provider.
- `src/tools/` is dev-only: production never imports `src/tools/alchemy-explorer/` ([Scene trait, lifecycle and mode](#scene-trait-lifecycle-and-mode)), and dev-only wiring elsewhere sits under `import.meta.env.DEV` (`src/game-modes.ts`).
- Root-relative `import.meta.glob` paths already load files outside `src/` (the normalized catalogue, `src/alchemy/catalogue-sources.ts`).

**The prompt lookup.** A dev-only module, `src/tools/alchemy-explorer/artwork-prompts.ts`, reads every artwork set with one eager glob, `import.meta.glob("/scripts/alchemy-art/*.json", { eager: true, import: "default" })`, guarded by `import.meta.env.DEV` so that even an accidental import outside the tools contributes no prompts to a production bundle.

**Prompts are scoped to a catalogue**, as material artwork configuration is ([Shared icon resolution](#shared-icon-resolution-and-catalogue-scoped-artwork)). Material ids are only meaningful within one catalogue source: the fixture's `water` is not the normalized catalogue's `water`, and the fixture's artwork is a test swatch. So each artwork set names the catalogue source its ids belong to, `catalogue: "<source name>"` (both current sets name `normalized`). A pure function, `artworkPromptsFor(source)`, turns the sets that name that source into a lookup returning `{ set, prompt }[]` for a material: one entry per such set that has a prompt for it, in set-name order. The set name is the file name without extension. The prompt is the set's appearance text only, without the shared style suffix, which belongs to the set's style rather than the material. Sets for other sources, or naming none, contribute nothing.

**Wiring.** The panel already knows the source it loaded (the trait's `catalogue` configuration). It builds `artworkPromptsFor(source)` when the catalogue loads and puts it on the Explorable model as `prompts`, beside the catalogue, graph and derived metadata, and drops it with them. The material provider reads `model.prompts`. Nothing compares a source name to a literal: the name only selects the sets whose `catalogue` equals it, as data.

**On the page.** The material provider adds one field per entry, labelled `Configured prompt (<set>)`, after its existing fields. It is the set's current prompt, which is what the next generation of that icon would send. The generator skips an icon whose file already exists, so after a set is edited the field can differ from the prompt that made the existing file; that request stays recorded in the set's `provenance.json`, which the page does not read. A material with no prompt gets no extra field, and the rest of its page is unchanged. A set without a well-formed `materials` table, or an entry whose `prompt` is not a string, contributes nothing rather than breaking the page. A set file that is not valid JSON is a build error, like any committed source file, so `npm run check` and CI catch it before it reaches anyone. The recipe provider, the inspector and the graph are unchanged.

**What this does not do.**

- **No copy of the prompts.** Nothing writes prompts into the catalogue, the material configuration, derived metadata or anything a player sees. The artwork sets stay the single source, so editing a set changes what the page shows.
- **No identity checks.** The lookup is keyed by the opaque material id as data, like any registry lookup. No code branches on a material, set or provider name.
- Out of scope: editing prompts from the Explorer, showing the generation request's other settings (they are in `provenance.json`), and prompts for recipes.

| Piece                                                                 | Where                                                           | Owns                                                  |
| --------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------- |
| Artwork sets (catalogue, prompts, seeds, style)                       | `scripts/alchemy-art/*.json` (#1522, #1523)                     | the one stored copy of each prompt                    |
| `artworkPromptsFor`                                                   | `src/tools/alchemy-explorer/artwork-prompts.ts` (dev-only)      | loading the sets and the per-catalogue, per-id lookup |
| `prompts` on the Explorable model, `Configured prompt (<set>)` fields | the panel (`room.ts`) builds it; the material provider reads it | whether a material page shows a prompt                |

## Layout and rendering

**Layout (proposal).** `layoutRecipeGraph(graph, depths)` is pure and deterministic. It assigns each element vertex a column by generation (unreachable elements in a final column), places each recipe junction between its inputs' column and its output's, and orders vertices within a column by the barycentre of their neighbours to reduce crossings. It adds no dependency. Whether this stays readable at the full catalogue's size is unverified until #1498 lands. If it does not, #1502 records the evidence on its ticket, and a library such as ELK or dagre is proposed in its own documentation PR before it is adopted.

**Renderer.** `renderRecipeGraph(layout)` builds one SVG element. Each element is a named square, each recipe an unnamed diamond. Arrows (one shared SVG marker) run from each input into the diamond and from the diamond to its output, and a `×2` label sits on a repeated ingredient's edge. It draws only what the layout gives it. It holds no catalogue knowledge and does not branch on element names.

## Scene trait, lifecycle and mode

| Piece                                                                                                   | Where                                                                     | Owns                                                              |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Records, catalogue sources, `buildRecipeGraph`, `generationDepths`, `withinCutoff`, `layoutRecipeGraph` | `src/alchemy/` (pure, no DOM)                                             | the model and derived queries                                     |
| `renderRecipeGraph`, the panel, pan and zoom                                                            | `src/tools/alchemy-explorer/` (dev-only)                                  | the panel's DOM, the SVG and the gesture binding                  |
| Service `devAlchemyExplorer: { show(config), hide(), dispose() }`                                       | built in `src/main.ts` under `import.meta.env.DEV`, wrapped in `lazyRoom` | the panel's lifetime                                              |
| Scene trait `devAlchemyExplorer`                                                                        | registered in `src/scene-behaviours.ts`; config type on `SceneTraits`     | when the panel shows: `enter` → `show(config)`, `exit` → `hide()` |
| Dev scene `alchemy-explorer` and a new dev mode                                                         | `src/game-modes.ts` (the only place a mode is named)                      | composition and configuration                                     |

- **Configuration** on the trait: `{ catalogue: <source name>, cutoff?: number, backTo: <mode> }`. With no `cutoff` the whole graph is drawn. With one, the panel draws `withinCutoff`'s subset and shows its counts.
- **Lifecycle.** `enter` mounts the panel through the service. Because `lazyRoom` builds the panel on `show` and disposes it on `hide`, leaving the scene removes its DOM, its SVG and its gesture binding, and returning builds it afresh. Nothing survives `exit`, and the trait needs no `update` hook.
- **Pan and zoom.** `@use-gesture/vanilla` is bound to the panel's own element: drag pans, wheel and pinch zoom about the pointer, as in the crystal-comparison view controls, reusing `wheelZoom` and playing `view.zoom` as a gesture begins. The binding is created by the panel and destroyed with it.
- **Navigation reuses what exists.** The mode is composed like `dev9`: `startScene: "alchemy-explorer"`, `onLoad: "scene"`, `runSetup: []`, `console: { name }` so the developer console lists it, `music: { style: "quiet" }` and its own `save` key. Like the object browser, the panel's header link leaves to the `backTo` mode with `modeLink(gameModeFor(backTo), …)` and plays `ui.back`. Because the Explorer is its mode's start scene, there is nothing beneath it for the `back` navigation action to pop to, so it adds no navigation action and no new sound.
- **Dev only.** The trait name starts with `dev`, only the new dev mode composes it, and production never imports `src/tools/alchemy-explorer/`. The pure `src/alchemy/` model has no dev dependency, so a later gameplay design can reuse it.

## The fixture

A small hand-written catalogue, committed beside the model tests, covers every case before the real catalogue is loaded:

| Recipe                                         | Covers                                                                     |
| ---------------------------------------------- | -------------------------------------------------------------------------- |
| water + fire → steam                           | an ordinary recipe (generation 1)                                          |
| earth + fire → lava                            | a second generation-1 element                                              |
| lava + water → steam                           | **multiple routes to one result**: steam's generation stays 1, the minimum |
| air + air → pressure                           | **a repeated ingredient** (`multiplicity: 2`, drawn `×2`)                  |
| pressure + earth → stone                       | a generation-2 element                                                     |
| stone + steam → spring, spring + water → stone | **a reachable cycle**: stone keeps generation 2, spring gets 3             |
| ghost + water → ghost                          | **an unreachable element**: a closed cycle never reached from the starters |

The starters are water, fire, earth and air. These are generic elemental ideas chosen for the tests, not taken from any catalogue. Every query has a fixture test, and so do the graph shape (vertex and edge counts, the `×2` edge, two recipes into steam), the renderer's element counts and the trait's mount and unmount.

## Verifying the first slice

1. `npm run check` passes, including `src/guardrails.test.ts` with no new baseline entries.
2. Model tests on the fixture: validation refuses a dangling reference, a three-input recipe and a duplicate id; the graph has 10 element vertices, 8 recipe junctions (the cycle row is two recipes) and one `×2` edge; generations are water, fire, earth and air 0, steam, lava and pressure 1, stone 2, spring 3, and ghost unreachable; a cutoff of 2 keeps 8 elements and 5 recipes, dropping spring, ghost and the three recipes of generation 3 or more or unreachable, and reports those counts.
3. Renderer and trait tests: one square per element and one diamond per recipe in the SVG, and after `exit` the host has no Explorer DOM left.
4. Manual: open the dev mode with `?mode=<id>` and check the fixture graph draws, pans and zooms, the cutoff counts show, and the back link leaves to the configured mode. Then switch the trait's `catalogue` to `normalized` (once #1498 provides it) and check the full graph loads.
