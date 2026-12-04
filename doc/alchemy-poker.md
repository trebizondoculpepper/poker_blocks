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

## First test slice

Build fixture cards with materials from the existing Poker Blocks catalogue. Verify at least one configured material effect on the score using the pre-transformation materials, alongside contributor selection and recipe results. A small test recipe table can reference these real materials, so the fixtures can run independently of the imported catalogue.

Use fixed rows for high card, a qualifying pair, three of a kind with competing recipes, two pair and full house with recipes crossing poker groups, and four of a kind where the two outside recipes beat the middle one. Add intersecting scored rows with competing recipes for their shared block and verify the higher-scoring row has first use. Check that noncontributing blocks stay out, both selected blocks retain their poker identity, and a seeded tie is reproducible. Verify the callback count and order, then test a winning action through level transition and save/restore.

## Open decisions

Same-action recipe cascades remain open. The first fixtures cover single-row selection and one cross-row conflict with different finalized scores. Each material has a derived base score (#1518): starters score 1, and any other reachable material scores the sum of its primary recipe's two ingredient base scores plus one, where the primary recipe is the lowest-scoring recipe among those that reach its minimum generation (ties broken by recipe ID). The full rule is in [the Explorer architecture](alchemy-explorer.md#derived-material-metadata-base-score-and-primary-recipe). How base score enters game scoring is still open.
