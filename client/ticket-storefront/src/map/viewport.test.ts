import { canvasUnitsPerPixel, fitView, MAX_ZOOM, panBy, toCanvasPoint, zoomAt, zoomOf } from './viewport';

const canvas = { width: 800, height: 400 };
const box = { left: 10, top: 20, width: 400, height: 200 };

test('zooming keeps the anchor point under the finger', () => {
    const anchor = { x: 600, y: 100 };
    const view = zoomAt(fitView(canvas), canvas, 2, anchor);

    expect(zoomOf(view, canvas)).toBe(2);
    expect((anchor.x - view.x) / view.width).toBeCloseTo(600 / 800);
    expect((anchor.y - view.y) / view.height).toBeCloseTo(100 / 400);
});

test('zoom is limited to the whole hall and the maximum', () => {
    expect(zoomAt(fitView(canvas), canvas, 0.2, { x: 0, y: 0 })).toEqual(fitView(canvas));
    expect(zoomOf(zoomAt(fitView(canvas), canvas, 100, { x: 400, y: 200 }), canvas)).toBe(MAX_ZOOM);
});

test('zooming out near an edge never shows space outside the hall', () => {
    const corner = zoomAt(fitView(canvas), canvas, 4, { x: 800, y: 400 });
    const wider = zoomAt(corner, canvas, 0.5, { x: 700, y: 350 });

    expect(wider.x + wider.width).toBeLessThanOrEqual(canvas.width);
    expect(wider.y + wider.height).toBeLessThanOrEqual(canvas.height);
});

test('panning stops at the edges of the hall', () => {
    const zoomed = zoomAt(fitView(canvas), canvas, 2, { x: 400, y: 200 });
    expect(panBy(zoomed, canvas, 10_000, 10_000)).toMatchObject({ x: 0, y: 0 });
    expect(panBy(zoomed, canvas, -10_000, -10_000)).toMatchObject({ x: 400, y: 200 });
    expect(panBy(fitView(canvas), canvas, 50, 50)).toEqual(fitView(canvas));
});

test('screen points map linearly onto the visible part of the hall', () => {
    const zoomed = { x: 200, y: 100, width: 400, height: 200 };
    expect(toCanvasPoint(zoomed, box, { x: 210, y: 120 })).toEqual({ x: 400, y: 200 });
    expect(canvasUnitsPerPixel(zoomed, box)).toBe(1);
    expect(canvasUnitsPerPixel(fitView(canvas), box)).toBe(2);
});
