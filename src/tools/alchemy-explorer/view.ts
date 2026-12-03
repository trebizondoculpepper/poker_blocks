/**
 * Pan and zoom for the Alchemy Explorer's graph (#1502), as use-gesture handlers over a plain
 * view state: drag pans, wheel and pinch zoom about the pointer. Wheel steps reuse the table's
 * `wheelZoom` curve; the graph needs a wider zoom range than the table, so the step is applied
 * here and clamped to `graphZoom`.
 */
import { wheelZoom } from "../../view-zoom";

export type GraphView = { x: number; y: number; scale: number };
export const graphZoom = { min: 0.05, max: 4 };

const clampScale = (scale: number) => Math.max(graphZoom.min, Math.min(graphZoom.max, scale));

/** Scales the view about a screen point, keeping the graph point under it in place. */
export function zoomAbout(view: GraphView, scale: number, px: number, py: number): void {
  const next = clampScale(scale);
  const factor = next / view.scale;
  view.x = px - (px - view.x) * factor;
  view.y = py - (py - view.y) * factor;
  view.scale = next;
}

/**
 * The starting view: the graph's width fitted to the viewport (at most 1:1) from the top, since
 * a recipe graph is far taller than wide and fitting its height would make every name illegible.
 * Drag to pan down.
 */
export function fitView(width: number, viewWidth: number) {
  const scale = clampScale(Math.min(1, viewWidth / width));
  return { x: Math.max(0, (viewWidth - width * scale) / 2), y: 0, scale };
}

type Origin = { origin: [number, number] };

/** Converts client (page) coordinates to the viewport's own, where the graph's translation applies. */
export type ToViewport = (clientX: number, clientY: number) => [number, number];

/** A `ToViewport` measured from an element's bounding rectangle at the moment of the gesture. */
export const viewportOf =
  (element: Element): ToViewport =>
  (clientX, clientY) => {
    const { left, top } = element.getBoundingClientRect();
    return [clientX - left, clientY - top];
  };

export function graphViewControls(
  view: GraphView,
  changed: () => void,
  zoomSound: () => void,
  toViewport: ToViewport,
) {
  let pinching = false;
  return {
    onDrag({ delta: [dx, dy] }: { delta: [number, number] }) {
      if (pinching) return;
      view.x += dx;
      view.y += dy;
      changed();
    },
    onWheel({
      first,
      last,
      event,
    }: {
      first: boolean;
      last: boolean;
      event: { deltaY: number; deltaMode: number; clientX: number; clientY: number };
    }) {
      if (first) zoomSound();
      // The end callback carries the previous native event again, not new movement.
      if (last) return;
      // Client coordinates, not offsetX/Y: those are relative to the event's target, which can be
      // the transformed SVG rather than the viewport.
      const [px, py] = toViewport(event.clientX, event.clientY);
      zoomAbout(view, view.scale * wheelZoom(1, event.deltaY, event.deltaMode), px, py);
      changed();
    },
    onPinch({
      first,
      last,
      da: [spacing],
      origin: [clientX, clientY],
      memo,
    }: Origin & { first: boolean; last: boolean; da: [number, number]; memo?: unknown }) {
      const start = (memo as { scale: number; spacing: number } | undefined) ?? {
        scale: view.scale,
        spacing,
      };
      if (first) zoomSound();
      pinching = !last;
      // use-gesture's origin is in client coordinates.
      const [px, py] = toViewport(clientX, clientY);
      zoomAbout(view, (start.scale * spacing) / Math.max(1, start.spacing), px, py);
      changed();
      return start;
    },
  };
}
