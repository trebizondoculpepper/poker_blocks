# Alchemy Poker game design document

Current game design direction ([playable mode design](https://github.com/trebizondoculpepper/poker_blocks/issues/1506)). The Alchemy Explorer is a separate developer tool for browsing the recipe catalogue.

## Design goals

Alchemy Poker grows out of Poker Blocks’ three-dimensional poker playfield. The experiment asks whether scoring poker hands can also create materials that change later choices. A row can earn points now and change what its cards can do on future turns. Position matters both for making a poker hand and for placing compatible materials next to each other.

Early recipes can steer a run toward distinct builds. Scoring, utility and economic traits are potential ways for material discoveries to change a player’s strategy. The first prototype tests the core loop of building rows, scoring, transforming the contributing cards and carrying those changes forward.

## Playfield

Cards are blocks on the existing three-dimensional grid. Scoring uses the existing line discovery rule: maximal gap-free rows along the three grid axes. A block can belong to several intersecting rows. It can contribute to each row’s poker score, with recipe conflicts resolved afterward in scoring order.

Recipes use neighbors in board order along the scored row. Two contributors separated by another block do not count as adjacent. Scored blocks remain on the field, and recipes update their materials in place.

## Cards and mode setup

A card has a poker rank and suit and an existing material. In Alchemy Poker, each starting block is randomly assigned one of the four starter materials: earth, air, fire or water. The mode omits the existing modifier trait. An element can later compose scoring, utility or economic traits so that early recipes can open different strategies.

## Material catalogue and recipe records

Use a shared TypeScript catalogue with one definition per material. Each definition has a stable ID, a name, an artwork asset reference, and its configured traits. Each block design has its own artwork asset. A card carries its current material ID. Mutable state belongs to the individual card and its attached traits.

Every material uses the same TypeScript definition type. A group of materials can compose reusable trait configurations for any behavior they share. For example, Gold, Steel and Lead could share a metal trait configuration and each attach or tune other traits independently. Registered trait handlers provide the behavior. Material IDs identify catalogue entries and recipe ingredients.

The definition type, its identity and artwork capabilities, and the default of one image on all six faces are specified in [the Explorer architecture](alchemy-explorer.md#material-definitions-and-artwork) (#1520).

Each recipe has a stable ID, exactly two unordered ingredient material IDs, and one output material ID. Both ingredient slots may use the same material. A successful recipe applies its single output material to both matched cards in place. Each card retains its own rank and suit. For example, if Earth plus Fire produces Lava, an Earth seven of hearts and a Fire seven of clubs become a Lava seven of hearts and a Lava seven of clubs.

## Shop, money and Presents

Alchemy Poker keeps the shop and money system. Shop offers may include cards with elements the player has not previously made. After every third round, award a Present containing a card whose material the player has never encountered. Shop stock rules, what counts as encountering a material, and what happens when every eligible material has been encountered are open.

## Catalogue import

The playable mode and Explorer share the initial catalogue import: the four starters at generation zero, plus elements through generation six inclusive. This limit only scopes the initial import. The playable mode adds no separate generation cap. The scoring fixtures use materials from the existing Poker Blocks catalogue and do not depend on importing the Alchemy catalogue.

## Scoring and recipes

Rows keep scoring every turn, including unchanged rows. Earlier hands can therefore contribute over more turns. A score-once rule that lets a modified row become eligible again is a possible later variant.

1. Evaluate the poker hands and finalize the score for the action using the materials present during scoring. Only blocks that contributed to a scored hand are eligible for an Alchemy recipe in that row.
2. Find recipes between physically adjacent contributors in each scored row. Poker groups determine which cards contribute. A recipe may cross groups within one scored hand, such as between the two ranks in two pair or full house.
3. Choose a maximum-size set of recipes whose pairs share no block. If several maximum-size sets qualify, choose randomly for the initial mode. Product value and generation remain available for future balancing.
4. Resolve scored rows in the existing scoring order, highest finalized score first. An earlier row gets first use of shared blocks. A later row can still form recipes using contributors that have not been used by an earlier row. Apply the chosen recipes after scoring. Each recipe replaces the material of both blocks with its single product. Both blocks keep their rank, suit and position. Unmatched blocks keep their material.

A high card has no pair of contributors. A scoring pair can run one recipe if its blocks touch and their materials match. Three of a kind can run at most one and leaves one contributor untransformed. Four of a kind, two pair and a full house can run up to two recipes. Two compatible outside pairs beat a recipe using only the middle two blocks.

## Lifecycle and carryover

Reuse the registered model lifecycle described in [Gameplay events](game-events.md) and the trait composition patterns in [Game architecture](game-architecture.md#modes-scenes-and-traits). Pure hand and recipe evaluation supplies candidate results. The configured Alchemy model trait owns applying recipes to the committed action, with any random choice drawn from the session RNG as part of the same transaction.

Expose three callback points with immutable context for registered subscribers:

- **Block scored** once per scoring contributor within its row, with block identity and scoring context.
- **Hand scored** once per finalized row. Use the existing `score.lineFinalized` contract for the hand category, contributors and result.
- **Recipe applied** once per chosen pair, with the row context, both block IDs, captured ingredient materials and product. Each changed block also reports its existing `block.materialChanged` fact for presentation.

Finalize every row and apply the total before resolving recipes. The action saves transformed materials before level completion, even if its score wins the level. The transformed materials carry into the next level. Presentation can animate the committed changes before the result screen using the shared presentation scheduler and required scopes.

## Post-scoring recipe step (#1532)

This is the architecture contract that the runtime (#1533), the playable mode (#1534) and their acceptance tests (#1508, #1509) build on. It refines "Lifecycle and carryover" above and the play order in [Gameplay events](game-events.md#resolution-order-for-a-play). It adds no new phase.

**Evidence (source audit of `main` at fcdefda).**

- `GameRun` resolves a play inside `transact` (`src/game-run.ts`). State, rewards and the random cursor are checkpointed and restored together on error, and facts are published only after commit.
- Scoring runs on `this.scoringField`. It emits `score.lineFinalized` per line (amount, `cardIds`, captured line), then `score.allLinesFinalized`, the working `score.beforeTotalApplied`, and `score.totalApplied` once. Then `play.afterScore` is emitted and the configured `afterScore` steps run, each drained before the next. `announceOutcome` and `play.completed` settle after that.
- Steps are registered in `playSteps` and attached by `playfieldControllers` (`src/lifecycle/play-phases.ts`). Composition order sets step order, and `validatePlayPhases` refuses an unknown or repeated step. A step receives `PlayStepContext` (command target, placed identities, pending countdowns, reactions) and returns the facts it caused.
- `changeMaterialCommitted` (`src/card-material.ts`) is the authoritative material change. It returns the new state and a captured `block.materialChanged` fact, which existing presentation responses already show (`src/material-transitions.ts`, `src/scene-traits/material-change-sounds.ts`).
- `chooseRecipes` and `transformedField` (`src/alchemy/recipe-matching.ts`, #1507) are the pure selection and result. They take scored rows, a recipe list and a random source.

**Composition.** A model controller trait, `alchemyRecipeController`, is registered in `playfieldControllers` with configuration `{ recipes: <registered recipe source> }`. Attaching it returns `afterScore: ["alchemy-recipes"]`. The Alchemy Poker mode composes it onto its playfield first, so the recipe step is the first post-score step and later steps (reactions, detonations) see the transformed field. Without the composition, nothing in the coordinator knows about recipes.

**What the step reads.** `PlayStepContext` gains two read-only capabilities, given to every step:

- `scoring`: the action's finalized rows as captured at `score.totalApplied`, in scoring discovery order. Each row has its blocks in board order (from the scored field, so these are the pre-transformation materials), `contributingIds`, `hand` and `points`. It is deep-frozen and is never a live view of `GameRun`.
- `random`: the run's session random source. It is drawn inside the action's transaction, so a rollback restores the cursor with the state.

Recipes come from the controller's configured source, resolved when the controller attaches. The step never names a material, mode or recipe.

**What the step does, once per play.** It builds the scored rows from `scoring`, calls `chooseRecipes(rows, recipes, random)`, then for each choice, in the order chosen:

1. emits `alchemy.recipeApplied` with a captured payload: `{ recipe, row: { blockIds, hand, points }, blockIds, ingredients, product }`;
2. changes both blocks' material through `changeMaterialCommitted`, which keeps rank, suit and cell and emits each block's `block.materialChanged`.

Highest-scoring rows get first use of shared blocks (the selector's order). Several disjoint recipes may apply in the one pass.

**No cascades in the action.** Selection reads only the captured scored rows, never the working field, and the step is listed once (`validatePlayPhases` refuses a duplicate). So a product cannot start another recipe in the same action, even when a valid follow-up recipe now touches it. It can match on a later action, when its row scores again. Granting a second pass would be an explicit future trait with its own design.

**Callback points and event semantics.** All three are immutable lifecycle facts with no working capability, delivered to registered subscribers like any other:

- **Block scored:** `score.blockScored`, emitted by the scoring coordinator once per contributing block of each finalized line, in board order, right after that line's `score.lineFinalized`. The payload is `{ blockId, line: { blockIds, hand, points } }`. Kickers get none. It is generic scoring vocabulary, not an Alchemy event.
- **Hand scored:** the existing `score.lineFinalized`, unchanged.
- **Recipe applied:** `alchemy.recipeApplied` as above, one per chosen pair, always before the two `block.materialChanged` facts it causes.

**Order within a play.** `score.lineFinalized` and `score.blockScored` for each line, then `score.allLinesFinalized`, `score.beforeTotalApplied` and `score.totalApplied`. The committed score is unchanged by recipes. Then `play.afterScore`, the recipe step and its facts, the other post-score steps, and settlement (`stage.won` or `stage.lost`, then `play.completed`).

**Rollback, completion and restoration.**

- An error anywhere in the action rolls back the transformations and the random draws with everything else, and publishes no recipe or material facts.
- A winning action has its transformations committed before settlement, so level completion and the save see the products, and the next level keeps them (the cards carry their material).
- Restoring a save loads the transformed materials and the random cursor. It never replays scoring or the recipe step.

**Presentation.** The low-to-high score narration and the material transitions afterwards play from captured facts on the shared presentation scheduler, through the existing `block.materialChanged` responses. Playback never calls a model hook, applies a recipe or draws random numbers. A presentation response may also show `alchemy.recipeApplied`, for example naming the recipe. Input stays available while it plays.

## First test slice

Build fixture cards with materials from the existing Poker Blocks catalogue. Verify at least one configured material effect on the score using the pre-transformation materials, alongside contributor selection and recipe results. A small test recipe table can reference these real materials, so the fixtures can run independently of the imported catalogue.

Use fixed rows for high card, a qualifying pair, three of a kind with competing recipes, two pair and full house with recipes crossing poker groups, and four of a kind where the two outside recipes beat the middle one. Add intersecting scored rows with competing recipes for their shared block and verify the higher-scoring row has first use. Check that noncontributing blocks stay out, both selected blocks retain their poker identity, and a seeded tie is reproducible. Verify the callback count and order, then test a winning action through level transition and save/restore.

## Prototype playfield materials and card faces (#1565)

The first local playable slice (#1534) and the developer previews (#1562, #1563) put Alchemy materials on real playfield blocks. This section records how a catalogue material becomes a playfield material and how its card face looks. It changes no rule above.

**Evidence (source audit of `main` at 426c117).**

- Every block's material is looked up in one registry: `getMaterialDefinition` (`src/materials.ts`) throws on an unknown id, and a saved card's material must be registered before restore (`materialRegistry.has`, the `storedPayload` mass provider). A `MaterialDefinition` requires `mass` (validated by `composeMaterials`), `materialFamily`, `acoustics`, `releaseStatus` and `appearance`. `transitionSound` falls back to `acoustics.attach` (`transitionSoundOf`).
- `installMaterialDefinitions` (`src/materials.ts`, #1177) adds validated definitions at runtime, refuses an id that is already installed and lists nothing in catalogues or pools. The trigger fixture uses it in development, awaited in `src/main.ts` before the run controller is created.
- Through generation six, six catalogue ids are also Poker Blocks ids: `earth`, `fire`, `water`, `cloud`, `steel` and `gold`. Each of these has its own scoring, reactions or appearance.
- A block's face art comes from `blockFaceArt` (`src/block-presentation.ts`) with `face: look.cardFace` (`src/rendered-blocks.ts`, `src/shop-view.ts`). `cardLook` returns the card's `MaterialDefinition`. The face is painted by a registered `cardFaces` entry (`src/visual/face-art.ts`). `rankAndSuit` prints rank above suit in the top-left (`rankAndSuitLayout`), and an acquired bonus label takes the bottom-right.
- Alchemy material definitions (`AlchemyMaterialDefinition`, `src/alchemy/material-definitions.ts`) carry identity and optional artwork. `materialFaceArt` turns artwork into `FaceArt` from images decoded at load (`decodeDefinitionAssets`). Nothing on the playfield calls it yet. The `normalized` source maps artwork for every material through generation six (#1561). The `fixture` source maps one test asset and leaves the rest without artwork.

**Alchemy materials are new playfield materials.** The four starters and every product are Alchemy materials, not the Poker Blocks materials of the same name. They bring no legacy scoring, reactions, triggers, shop prices or Present eligibility.

**Playfield ids are namespaced.** An Alchemy material's playfield id is `alchemy:<catalogue source>:<catalogue id>` (for example `alchemy:normalized:earth`), formed by one pure function, `alchemyPlayfieldId(source, id)`. This applies to every Alchemy material alike, so no collision is resolved by asking which id it is. The configured recipe table and the starter deal use playfield ids. Catalogue ids stay the keys of catalogue records and artwork. The card's display name is the material's catalogue name.

**One shared neutral configuration.** Each Alchemy playfield `MaterialDefinition` is composed from its Alchemy definition and one configured `neutral` playfield configuration:

| Field                          | Value                                                                                                                |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `id`, `name`                   | the namespaced id; the catalogue name                                                                                |
| `mass`                         | the configuration's `mass`, one `PhysicalMass` for every Alchemy material                                            |
| `materialFamily`               | the material's own playfield id: each Alchemy material is its own family (assumption: neutral for diversity scoring) |
| `acoustics`, `transitionSound` | the configuration's values, existing sound ids                                                                       |
| `releaseStatus`                | `provisional`                                                                                                        |
| `lifecycle`                    | `{ parent: "ordinaryCard" }`                                                                                         |
| `payloadEligible`              | `false`; no `shop`, `transmogrifier`, `scoringModifier`, `reactions` or `triggerable`                                |
| `appearance`                   | the configuration's base appearance: plain card stock with readable ink                                              |
| `cardFace` and `cardArtwork`   | see the card face below                                                                                              |

The configuration is data on the trait that installs the materials, not a table keyed by material. A later material that needs its own behaviour composes traits onto its Alchemy definition, as [Material catalogue and recipe records](#material-catalogue-and-recipe-records) describes.

**Installation is a configured mode capability.** A mode composes an `alchemyMaterials` mode trait: `{ catalogue: <source name>, cutoff: 6, playfield: <neutral configuration> }`. Before the mode opens (page load or console switch), its registered preparation handler loads the source (`loadMaterialDefinitions`), keeps the definitions at or below the cutoff, and decodes their assets once (`decodeDefinitionAssets`). It then installs the composed playfield definitions with `installMaterialDefinitions`.

- Preparation handlers are a registry keyed by mode-trait name, and the run controller awaits the ones the mode composes before its load handler runs. A source already installed is not installed again.
- A missing local catalogue refuses the mode with the loader's message and opens nothing. No mode or source name is compared.
- Tests compose the trait with the committed `fixture` source. The `normalized` source runs only locally, and these modes are dev-only.

**The card face: rank and suit with the material's icon.** The playfield definition names a new registered card face, `rankSuitAndArtwork`, and supplies `cardArtwork: { paint?, caption }`:

- `paint` is the material's `FaceArt.paint` from `materialFaceArt`. It is omitted when the material has no artwork.
- `caption` is the material's display name.
- `CardFaceOptions` gains `artwork` and `caption`. `rendered-blocks.ts` and `shop-view.ts` pass `look.cardArtwork` through with `look.cardFace` for every block alike. Faces that don't use them, such as `rankAndSuit` and `concealed`, ignore them.

`rankSuitAndArtwork` paints:

- the artwork fitted, aspect kept, into a box clear of rank and suit (`artworkBox`, the face's upper right: x 0.46–0.92, y 0.08–0.54 of the face, right of the rank and suit column, which ends at x 0.44);
- or, without artwork, the caption centred in that box, on up to two lines, scaled down to fit;
- then rank above suit exactly as `rankAndSuit` does (same layout and ink).

An acquired-bonus label still takes the bottom-right, clear of the box.

**Out of scope.** The separate game demo mode, distribution and the catalogue licence (#1515), shop and Present rules, how base score enters scoring, and per-material behaviour.

## Developer previews

Two developer modes, Dev Zero and Dev One, show Alchemy materials on real blocks before the playable mode is tuned. Both compose the `alchemyMaterials` mode trait (#1534, [Prototype playfield materials and card faces](#prototype-playfield-materials-and-card-faces-1565)), so the materials they show are the installed, neutral playfield materials with the `rankSuitAndArtwork` face. Neither adds a renderer contract.

### Dev Zero: single-block material audition (#1562)

**Evidence (source audit of `main` after #1567).**

- The object browser (`src/tools/object-browser.ts`, dev9) already draws one turning block with the game's own renderer: `createBlockAppearance(cardFaceArt(...), definition, size)` on its own `THREE.WebGLRenderer`, turned by `createPreviewRotation` (`src/tools/preview-rotation.ts`, a turntable with a configurable speed) on `requestAnimationFrame`.
- Developer rooms are scene traits whose behaviour shows and hides a room (`devObjectBrowser` in `src/scene-behaviours.ts`), built lazily through `lazyRoom` (`src/tools/lazy-room.ts`), so a hidden room holds no WebGL context.
- `standardDeck` (`src/cards.ts`) holds every supported rank and suit. `blockFaceArt` with `face`, `artwork` and `caption` from the card's look paints the face. `cardLook` returns the card's installed `MaterialDefinition`.

**Composition.** Dev Zero (`dev0`) is replaced:

- It composes the `alchemyMaterials` trait with the same configuration as the playable prototype, so its materials are installed before it opens.
- `onLoad: "scene"`, so no run is created.
- Its start scene, `material-audition`, carries a dev scene trait, `devMaterialAudition: { catalogue, backTo }`. The trait's behaviour shows the room on enter and hides it on exit, through a `lazyRoom`.
- Its old composition (the title and play with every registered Poker Blocks material) is dropped. The `dev` alias still opens it.

**The room.**

- **Dropdowns.** There are three independent dropdowns.
  - Material lists the configured source's kept materials, in catalogue order, by display name. The room reads them with `loadMaterialDefinitions` and the cutoff, and uses `alchemyPlayfieldId` for each value.
  - Rank and suit list every rank and suit in `standardDeck`.
  - Changing one dropdown rebuilds the preview block and keeps the other two selections.
- **The block.** One block, a `standardDeck` card with the chosen rank and suit and the chosen material (`rematerial`), drawn exactly as the table draws it: `createBlockAppearance(blockFaceArt(card, { face, artwork, caption, bonus: null }), cardLook(card), size)`. The material's icon shows when it has one, and its name in the artwork box when it has none. A slow turntable from `createPreviewRotation` turns it, and dragging works as in the object browser.
- **Lifecycle.** The room owns its renderer, DOM, listeners and animation frame. `hide` disposes them, and leaving and re-entering the mode builds it afresh with the default selection (the first material, ace of spades).
- **Sounds.** Changing a selection plays `ui.click`, and the back link plays `ui.back`, reusing existing ids.

**Verification.** A unit test drives the room's selection model: one dropdown change keeps the other two, and every material, rank and suit combination is offered. The test uses the committed `fixture` source, where `water` has a test asset and the other materials have none. A manual check in the browser, through the normal `?mode=dev0` entry, covers materials with icons, rank and suit changes, and leaving and re-entering the mode. Every normalized material through generation six now has an icon (#1561), so the name fallback is verified on the fixture source: the room's test paints a fixture material without artwork through `rankSuitAndArtwork` and checks that its caption is drawn.

**Out of scope.** The playable demo, scoring, and changes to the object browser.

### Dev One: shuffled-material playfield preview (#1563)

**Evidence (source audit of `main` at 960a12a, after #1570 and #1571).**

- Play resolves in `GameRun.resolvePlay` (`src/game-run.ts`). Its scoring phase always calls `scoreFieldWithPassives` (`src/passive-effects.ts`), and nothing in `RunRules` (`src/run-rules.ts`) can replace that scorer.
- `roundOutcome` (`src/dealer.ts`) decides a stage only from score against target and plays left. `sandboxRunRules` makes both unlimited, so a sandbox stage is never won or lost. An empty hand and deck decide nothing: no code ends a stage for running out of cards.
- Deck-builder operations (`src/deck-builder.ts`, [doc/deck-builders.md](deck-builders.md)) are registered by name and run on a stream seeded from the run's recorded seed. `standardTemplates` appends the 52 rank and suit templates and numbers later copies, and `shuffle` permutes the list. No operation makes one card per material. `assignBalanced` cycles a pool across existing cards, so it cannot give a deck exactly one card per material.
- `materialPools` (`src/materials.ts`) is a registry of named material lists. The `alchemyMaterials` preparation (`prepareAlchemyMaterials`, `src/alchemy/mode-materials.ts`) installs materials but registers no pool.
- `modeTraitRules.alchemyMaterials` (`src/mode-trait-rules.ts`, merged with #1534 in #1570) composes `alchemyRecipeController` onto the playfield, so a mode cannot install Alchemy materials without also resolving their recipes.
- `onLoad: "newRun"` starts a new run on every page load, with a fresh seed from the injected seed service.

**Composition.** Dev One (`dev1`) is replaced. Its old composition (sandbox play with every registered Poker Blocks material and a material sample on the field) is dropped.

- **Mode traits.** It composes `alchemyMaterials` with the same configuration as the playable prototype (dev24), and `onLoad: "newRun"`, so a reload deals a fresh deck.
- **No recipes.** It does not compose `alchemyRecipes`, so no recipe resolves.
- **No picker.** It has no material picker.
- **Run setup.** In order:
  1. `sandbox`: unlimited target, plays and discards, so no stage is won, lost or completed.
  2. `devUnscored`: plays score nothing.
  3. `deckBuilder` with two operations, `onePerMaterial` over the pool the preparation registers (below), then `shuffle`.

**Recipes are their own mode trait.** The recipe controller is no longer composed by `alchemyMaterials`. A new mode trait, `alchemyRecipes: { catalogue }`, has a mode-trait rule that puts `alchemyRecipeController` first on the playfield, naming that catalogue's registered recipe source. The playable prototype (dev24) composes both traits. A mode that composes only `alchemyMaterials` installs the materials and resolves no recipes. The preparation still registers the recipe source, so composing `alchemyRecipes` needs no other step. No trait is read as a flag: each brings its own rule.

**The material pool.** The `alchemyMaterials` preparation also registers a material pool, named by one pure function `alchemyMaterialPool(source)` (`alchemy:<source>`). The pool lists the installed playfield definitions in catalogue order. Like the recipe source, it is registered once per source.

**One card per material: `onePerMaterial { pool }`.** A new deck-builder operation:

- It appends one fresh card for each material in the named pool, in pool order.
- Each card takes the next standard rank and suit template, cycling through the 52 in their usual order. The first copy of a template keeps its standard id, and later copies are numbered as `standardTemplates` numbers them.
- Its material is set with `rematerial`.
- An empty or unknown pool is a `DeckBuilderError`.

The following `shuffle` permutes the cards with the builder's stream, so every eligible material appears exactly once, in an order drawn from the run's seed. The stage start's own shuffle (#551) then deals through that deck once. Which rank and suit a material gets is an assumption of this preview, not a game rule.

**Unscored play: `devUnscored`.** A new testing-only run setup step:

- **Policy.** Its `policy` pass sets a new `RunRules` field, `scoreLines`. That field is the line scorer the play's scoring phase calls, and when it is left out the scorer is `scoreFieldWithPassives`.
- **What it scores.** The `devUnscored` scorer finds no lines. Placement and every other play phase run as usual, the scoring phase emits its events with no lines and a total of 0, and the score stays 0.
- **Resumed runs.** Like `sandbox`, it is a policy, so it also applies to a resumed run.
- **Scope.** The scorer is configuration read uniformly by `resolvePlay`, not a branch. Dev One is the only mode that composes it.

**Play.**

- **Controls.** The normal hand and drag-to-place controls place cards. Discards work as in a sandbox.
- **Faces.** Cards are drawn through the ordinary card and block path, with the `rankSuitAndArtwork` face, so each shows rank, suit and the material's icon, or its name when it has none.
- **When the deck runs out.** The hand empties and nothing more happens. No result screen opens, the stage does not complete, and the board stays open for inspection.
- **Sounds.** Existing sounds play: placement, discard and the empty score. No new sound id is needed.

**Experimental Poker Blocks materials.** After #1562 and this change, no developer mode deals the `registered` pool. Experiments stay visible in the object browser (`?mode=dev9#materials/<id>`) and through `uniformMaterialDeck`. The `registered` pool and its test that experiments stay out of the `gameplay` pool are unchanged.

**Verification.**

- **Unit tests.**
  - `onePerMaterial` gives one card per pool material, cycles templates without duplicate ids, and rejects an empty or unknown pool.
  - The fixture source's pool is registered once.
  - A run built from Dev One's setup on the `fixture` source deals every fixture material exactly once in a seed-dependent order, and two seeds give different orders.
  - With `devUnscored`, a play that would make a pair scores 0, and the stage is still playing once the deck and hand are empty.
  - A mode with `alchemyMaterials` and no `alchemyRecipes` has no recipe controller.
- **Manual check.** In the browser, through `?mode=dev1`: manual placement of several cards, exhaustion without a result screen, and a different deck after a reload.

**Out of scope.** Full scoring, recipe resolution, the playable demo and a material picker.

## Open decisions

Same-action recipe cascades remain open. The first fixtures cover single-row selection and one cross-row conflict with different finalized scores. Each material has a derived base score (#1518): starters score 1, and any other reachable material scores the sum of its primary recipe's two ingredient base scores plus one, where the primary recipe is the lowest-scoring recipe among those that reach its minimum generation (ties broken by recipe ID). The full rule is in [the Explorer architecture](alchemy-explorer.md#derived-material-metadata-base-score-and-primary-recipe). How base score enters game scoring is still open.
