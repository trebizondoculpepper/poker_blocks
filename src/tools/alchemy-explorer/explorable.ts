/**
 * Explorable objects and their shared detail page (#1528; doc/alchemy-explorer.md, "Explorable
 * objects and detail pages"). An object is an address (a provider name and an opaque ID) that a
 * registered provider describes as a title, fields and labelled links. `explore` walks those links
 * breadth first to a depth, `renderExplored` draws the result and the route helpers read and write
 * the Explorer's own query parameters. None of it knows any provider: materials and recipes are
 * registered by their own tickets (#1525, #1526).
 */
import type { RecipeGraph } from "../../alchemy/graph";
import type { Catalogue } from "../../alchemy/records";
import { Registry } from "../../core/registry";
import type { ArtworkPromptLookup } from "./artwork-prompts";
import type { InspectorModel } from "./inspector";
import { escape } from "./render";

export type ExplorableAddress = { readonly provider: string; readonly id: string };
export type ExplorableLink = {
  readonly label: string;
  readonly target: ExplorableAddress;
  /** 2 for a repeated ingredient, never two links. */
  readonly multiplicity: number;
};
export type ExplorableEntry = {
  readonly title: string;
  readonly fields: readonly (readonly [label: string, value: string])[];
  /** In a stable, provider-defined order. */
  readonly links: readonly ExplorableLink[];
  /**
   * The object's icon, drawn next to its title (#1536; doc/alchemy-explorer.md, "Explorable
   * icons"). Set only by a provider whose objects have one; the title is the fallback.
   */
  readonly icon?: { readonly url: string; readonly alt: string };
};
/** Describes one object by its ID; undefined for an ID it doesn't know. */
export type ExplorableProvider = (id: string) => ExplorableEntry | undefined;

/** What a provider is built from: the Explorer's loaded catalogue, whole graph and derived values. */
export type ExplorableModel = {
  readonly catalogue: Catalogue;
  readonly graph: RecipeGraph;
  readonly derived: InspectorModel;
  /** The loaded catalogue's artwork prompts (#1542); omitted: none. */
  readonly prompts?: ArtworkPromptLookup;
};
export type ExplorableProviderFactory = (model: ExplorableModel) => ExplorableProvider;

/** Provider factories by provider name. Material and recipe providers register here. */
export const explorableProviders = new Registry<ExplorableProviderFactory>("explorable provider");

export type ExplorableProviders = ReadonlyMap<string, ExplorableProvider>;

/** Builds every registered provider for a loaded catalogue; the page drops them with it. */
export function buildProviders(
  model: ExplorableModel,
  registry: Registry<ExplorableProviderFactory> = explorableProviders,
): ExplorableProviders {
  return new Map(registry.names().map((name) => [name, registry.get(name)(model)]));
}

/** The default number of link steps a page expands from its root. */
export const defaultExploreDepth = 2;
/**
 * The depths a URL may ask for: at least one, so the root's links are always listed, and at most
 * five, so a hand-edited link can't draw the whole catalogue.
 */
export const maxExploreDepth = 5;

/** One object on a page. `entry` is undefined when no provider knows the address. */
export type ExploredObject = {
  readonly address: ExplorableAddress;
  readonly depth: number;
  readonly entry: ExplorableEntry | undefined;
  /** Its links, each expanded or not; empty when unknown. */
  readonly links: readonly ExploredLink[];
};
export type ExploredLink = {
  readonly label: string;
  readonly multiplicity: number;
  readonly target: ExplorableAddress;
  /** The target's title, or its ID when it is unknown. */
  readonly title: string;
  /** Why the target isn't expanded here, for display; empty when it is expanded. */
  readonly note: string;
  /** The expanded target, present only at its first and shallowest appearance. */
  readonly expanded: ExploredObject | undefined;
};

const notes = { shown: "already shown", unknown: "not in the catalogue" };

const keyOf = ({ provider, id }: ExplorableAddress) => JSON.stringify([provider, id]);
const describe = (providers: ExplorableProviders, { provider, id }: ExplorableAddress) =>
  providers.get(provider)?.(id);

/**
 * The page for `root`, expanded breadth first to `depth` link steps. Each address is expanded at
 * most once, where it first appears; a later reference, a cycle back to the root included, is
 * listed and marked as already shown. Objects at the depth limit are listed by title only.
 */
export function explore(
  root: ExplorableAddress,
  depth: number,
  providers: ExplorableProviders,
): ExploredObject {
  type Draft = { address: ExplorableAddress; depth: number; entry: ExplorableEntry | undefined };
  const drafts = new Map<string, Draft & { links: ExploredLink[] }>();
  const claim = (draft: Draft) => {
    const object = { ...draft, links: [] as ExploredLink[] };
    drafts.set(keyOf(draft.address), object);
    return object;
  };
  const start = claim({ address: root, depth: 0, entry: describe(providers, root) });
  const queue = start.entry ? [start] : [];
  for (let next = queue.shift(); next; next = queue.shift()) {
    if (next.depth >= depth) continue;
    for (const { label, target, multiplicity } of next.entry!.links) {
      const entry = describe(providers, target);
      const seen = drafts.has(keyOf(target));
      const expands = !seen && entry !== undefined && next.depth + 1 < depth;
      const expanded = expands
        ? claim({ address: target, depth: next.depth + 1, entry })
        : undefined;
      if (expanded) queue.push(expanded);
      next.links.push({
        label,
        multiplicity,
        target,
        title: entry?.title ?? target.id,
        note: entry ? (seen ? notes.shown : "") : notes.unknown,
        expanded,
      });
    }
  }
  return start;
}

/** The Explorer's own query parameters (doc/alchemy-explorer.md, "Routes and navigation"). */
export const routeParameters = { provider: "explore", id: "id", depth: "depth" };

export type ExplorerRoute = { readonly address: ExplorableAddress; readonly depth: number };

/** The detail page a URL asks for, or undefined for the graph. */
export function routeOf(url: URL): ExplorerRoute | undefined {
  const provider = url.searchParams.get(routeParameters.provider);
  if (provider === null) return undefined;
  const requested = Number(url.searchParams.get(routeParameters.depth) ?? defaultExploreDepth);
  const depth = Number.isInteger(requested)
    ? Math.min(maxExploreDepth, Math.max(1, requested))
    : defaultExploreDepth;
  return { address: { provider, id: url.searchParams.get(routeParameters.id) ?? "" }, depth };
}

/**
 * `url` showing `route`, or the graph when `route` is undefined. Only the Explorer's own
 * parameters change; a default depth is left out of the URL.
 */
export function routeHref(url: URL, route: ExplorerRoute | undefined): string {
  const next = new URL(url);
  for (const name of Object.values(routeParameters)) next.searchParams.delete(name);
  if (route) {
    next.searchParams.set(routeParameters.provider, route.address.provider);
    next.searchParams.set(routeParameters.id, route.address.id);
    if (route.depth !== defaultExploreDepth)
      next.searchParams.set(routeParameters.depth, String(route.depth));
  }
  return next.href;
}

/** The data attributes the panel's click handling finds a page's links by. */
export const detailLinks = { open: "data-explore-open", graph: "data-explore-graph" };

const fieldList = (fields: ExplorableEntry["fields"]) =>
  fields.length === 0
    ? ""
    : `<dl>${fields.map(([label, value]) => `<dt>${escape(label)}</dt><dd>${escape(value)}</dd>`).join("")}</dl>`;

const addressText = ({ provider, id }: ExplorableAddress) => `${provider} ${id}`;

function linkItem(link: ExploredLink, href: (address: ExplorableAddress) => string): string {
  const count = link.multiplicity > 1 ? ` ×${link.multiplicity}` : "";
  const note = link.note ? ` <span class="alchemy-detail-note">(${escape(link.note)})</span>` : "";
  const anchor = `<a href="${escape(href(link.target))}" ${detailLinks.open}>${escape(link.title)}</a>`;
  const nested = link.expanded ? objectBlock(link.expanded, href, "section") : "";
  return `<li><span class="alchemy-detail-label">${escape(link.label)}</span> ${anchor}${count}${note}${nested}</li>`;
}

function objectBlock(
  object: ExploredObject,
  href: (address: ExplorableAddress) => string,
  tag: string,
): string {
  const title = object.entry?.title ?? object.address.id;
  const icon = object.entry?.icon
    ? `<img class="alchemy-detail-icon" src="${escape(object.entry.icon.url)}" alt="${escape(object.entry.icon.alt)}">`
    : "";
  const heading = object.depth === 0 ? `<h2>${icon}${escape(title)}</h2>` : "";
  const links =
    object.links.length === 0
      ? ""
      : `<ul>${object.links.map((link) => linkItem(link, href)).join("")}</ul>`;
  return `<${tag} class="alchemy-detail-object" data-depth="${object.depth}">${heading}${fieldList(object.entry?.fields ?? [])}${links}</${tag}>`;
}

/**
 * The detail page's markup for an explored root. `href` gives each link's URL with that object as
 * the new root, and `graphHref` the way back to the graph. An unknown root says so explicitly.
 */
export function renderExplored(
  root: ExploredObject,
  href: (address: ExplorableAddress) => string,
  graphHref: string,
): string {
  const back = `<a class="alchemy-detail-return" href="${escape(graphHref)}" ${detailLinks.graph}>Back to the graph</a>`;
  const body = root.entry
    ? objectBlock(root, href, "article")
    : `<article class="alchemy-detail-object alchemy-detail-unknown"><h2>Not found</h2><p>${escape(addressText(root.address))} is not in the catalogue.</p></article>`;
  return `<nav>${back}</nav>${body}`;
}
