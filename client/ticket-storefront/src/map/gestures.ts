import {
    canvasUnitsPerPixel, distance, midpoint, panBy, toCanvasPoint, zoomAt, type CanvasSize, type Point, type View,
} from './viewport';

// Жесты карты: перетаскивание одним пальцем или мышью, pinch двумя пальцами, Ctrl + колесо.
// На самой карте у браузера отключены собственные жесты (touch-action: none), поэтому они не
// прокручивают страницу сайта; вне карты прокрутка обычная.

const DRAG_THRESHOLD_PX = 6;
const WHEEL_ZOOM_RATE = 0.01;

export interface GestureTarget {
    element: SVGSVGElement;
    canvas: CanvasSize;
    getView(): View;
    setView(view: View): void;
}

export interface Gestures {
    // Клик, которым закончилось перетаскивание, место выбирать не должен.
    wasDragged(): boolean;
    detach(): void;
}

interface GestureState {
    pointers: Map<number, Point>;
    travelled: number;
    dragged: boolean;
}

const screenPoint = (event: PointerEvent | WheelEvent): Point => ({ x: event.clientX, y: event.clientY });

const panWithPointer = (target: GestureTarget, previous: Point, current: Point) => {
    const scale = canvasUnitsPerPixel(target.getView(), target.element.getBoundingClientRect());
    target.setView(panBy(target.getView(), target.canvas, (current.x - previous.x) * scale, (current.y - previous.y) * scale));
};

const pinchWithPointers = (target: GestureTarget, before: Point[], after: Point[]) => {
    const box = target.element.getBoundingClientRect();
    const anchor = toCanvasPoint(target.getView(), box, midpoint(before[0], before[1]));
    const factor = distance(after[0], after[1]) / Math.max(distance(before[0], before[1]), 1);
    target.setView(zoomAt(target.getView(), target.canvas, factor, anchor));
    panWithPointer(target, midpoint(before[0], before[1]), midpoint(after[0], after[1]));
};

const movePointer = (target: GestureTarget, state: GestureState, event: PointerEvent) => {
    const previous = state.pointers.get(event.pointerId);
    if (!previous) return;
    const current = screenPoint(event);
    const before = [...state.pointers.values()];
    state.pointers.set(event.pointerId, current);
    state.travelled += distance(previous, current);
    if (state.travelled < DRAG_THRESHOLD_PX) return;

    state.dragged = true;
    if (before.length >= 2) pinchWithPointers(target, before.slice(0, 2), [...state.pointers.values()].slice(0, 2));
    else panWithPointer(target, previous, current);
};

const zoomWithWheel = (target: GestureTarget, event: WheelEvent) => {
    // Обычное колесо прокручивает страницу; зум — только с Ctrl (так же приходит pinch тачпада).
    if (!event.ctrlKey) return;
    event.preventDefault();
    const anchor = toCanvasPoint(target.getView(), target.element.getBoundingClientRect(), screenPoint(event));
    target.setView(zoomAt(target.getView(), target.canvas, Math.exp(-event.deltaY * WHEEL_ZOOM_RATE), anchor));
};

export const attachGestures = (target: GestureTarget): Gestures => {
    const state: GestureState = { pointers: new Map(), travelled: 0, dragged: false };

    const onDown = (event: PointerEvent) => {
        if (state.pointers.size === 0) Object.assign(state, { travelled: 0, dragged: false });
        state.pointers.set(event.pointerId, screenPoint(event));
    };
    const onMove = (event: PointerEvent) => movePointer(target, state, event);
    const onUp = (event: PointerEvent) => { state.pointers.delete(event.pointerId); };
    const onWheel = (event: WheelEvent) => zoomWithWheel(target, event);

    target.element.addEventListener('pointerdown', onDown);
    target.element.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    return {
        wasDragged: () => state.dragged,
        detach: () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        },
    };
};
