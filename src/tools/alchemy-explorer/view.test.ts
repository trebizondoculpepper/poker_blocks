import { describe, expect, it, vi } from "vite-plus/test";
import { fitView, graphViewControls, graphZoom, zoomAbout, type GraphView } from "./view";

describe("Alchemy Explorer pan and zoom (#1502)", () => {
  it("zooms about a point, keeping the graph point under it in place", () => {
    const view: GraphView = { x: 10, y: 20, scale: 1 };
    const before = { x: (100 - view.x) / view.scale, y: (50 - view.y) / view.scale };
    zoomAbout(view, 2, 100, 50);
    expect(view.scale).toBe(2);
    expect((100 - view.x) / view.scale).toBeCloseTo(before.x);
    expect((50 - view.y) / view.scale).toBeCloseTo(before.y);
  });

  it("clamps the zoom to the graph's range", () => {
    const view: GraphView = { x: 0, y: 0, scale: 1 };
    zoomAbout(view, 100, 0, 0);
    expect(view.scale).toBe(graphZoom.max);
    zoomAbout(view, 0, 0, 0);
    expect(view.scale).toBe(graphZoom.min);
  });

  it("fits a wide graph's width to the viewport, never enlarging a narrow one", () => {
    expect(fitView(2000, 1000)).toEqual({ x: 0, y: 0, scale: 0.5 });
    expect(fitView(200, 1000)).toEqual({ x: 400, y: 0, scale: 1 });
  });

  it("pans on drag, zooms on wheel and plays the zoom sound once per gesture", () => {
    const view: GraphView = { x: 0, y: 0, scale: 1 };
    const changed = vi.fn();
    const sound = vi.fn();
    const controls = graphViewControls(view, changed, sound, (x, y) => [x, y]);
    controls.onDrag({ delta: [5, -3] });
    expect(view).toMatchObject({ x: 5, y: -3 });
    const wheel = { deltaY: -100, deltaMode: 0, clientX: 0, clientY: 0 };
    controls.onWheel({ first: true, last: false, event: wheel });
    controls.onWheel({ first: false, last: false, event: wheel });
    controls.onWheel({ first: false, last: true, event: wheel });
    expect(sound).toHaveBeenCalledTimes(1);
    expect(view.scale).toBeGreaterThan(1);
    expect(changed).toHaveBeenCalledTimes(3);
  });

  it("zooms a pinch relative to its starting spacing and ignores drags meanwhile", () => {
    const view: GraphView = { x: 0, y: 0, scale: 1 };
    const controls = graphViewControls(
      view,
      () => {},
      () => {},
      (x, y) => [x, y],
    );
    const memo = controls.onPinch({ first: true, last: false, da: [100, 0], origin: [0, 0] });
    controls.onPinch({ first: false, last: false, da: [200, 0], origin: [0, 0], memo });
    expect(view.scale).toBe(2);
    controls.onDrag({ delta: [50, 50] });
    expect(view).toMatchObject({ x: 0, y: 0 });
  });

  it("anchors wheel and pinch zoom at the viewport-local point under the pointer", () => {
    // A viewport 60px below and 10px right of the page origin.
    const toViewport = (x: number, y: number): [number, number] => [x - 10, y - 60];
    const anchored = (zoom: (controls: ReturnType<typeof graphViewControls>) => void) => {
      const view: GraphView = { x: 0, y: 0, scale: 1 };
      zoom(
        graphViewControls(
          view,
          () => {},
          () => {},
          toViewport,
        ),
      );
      // The graph point that was under client (110, 160), i.e. viewport (100, 100), stays there.
      return [(100 - view.x) / view.scale, (100 - view.y) / view.scale];
    };
    const wheel = { deltaY: -100, deltaMode: 0, clientX: 110, clientY: 160 };
    for (const point of [
      anchored((c) => c.onWheel({ first: true, last: false, event: wheel })),
      anchored((c) => {
        const memo = c.onPinch({ first: true, last: false, da: [100, 0], origin: [110, 160] });
        c.onPinch({ first: false, last: false, da: [200, 0], origin: [110, 160], memo });
      }),
    ]) {
      expect(point[0]).toBeCloseTo(100);
      expect(point[1]).toBeCloseTo(100);
    }
  });
});
