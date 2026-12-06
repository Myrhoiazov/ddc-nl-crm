// Чистая геометрия карты: видимая область — это viewBox SVG в координатах схемы зала.
// Пропорции области всегда равны пропорциям схемы, поэтому пересчёт экран -> схема линеен.

export interface CanvasSize {
    width: number;
    height: number;
}

export interface View {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface Point {
    x: number;
    y: number;
}

// При шестикратном увеличении место зала на 20 кресел в ряду на экране 360 px шире 44 px.
export const MAX_ZOOM = 6;
export const ZOOM_STEP = 1.5;

export const fitView = (canvas: CanvasSize): View => ({ x: 0, y: 0, width: canvas.width, height: canvas.height });

export const zoomOf = (view: View, canvas: CanvasSize): number => canvas.width / view.width;

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

const clampView = (view: View, canvas: CanvasSize): View => ({
    ...view,
    x: clamp(view.x, 0, canvas.width - view.width),
    y: clamp(view.y, 0, canvas.height - view.height),
});

// Точка схемы под пальцем или курсором остаётся на месте — так ведёт себя привычный зум карт.
export const zoomAt = (view: View, canvas: CanvasSize, factor: number, anchor: Point): View => {
    const zoom = clamp(zoomOf(view, canvas) * factor, 1, MAX_ZOOM);
    const width = canvas.width / zoom;
    const height = canvas.height / zoom;
    const ratioX = (anchor.x - view.x) / view.width;
    const ratioY = (anchor.y - view.y) / view.height;
    return clampView({ x: anchor.x - ratioX * width, y: anchor.y - ratioY * height, width, height }, canvas);
};

export const panBy = (view: View, canvas: CanvasSize, deltaX: number, deltaY: number): View => (
    clampView({ ...view, x: view.x - deltaX, y: view.y - deltaY }, canvas)
);

export const viewCenter = (view: View): Point => ({ x: view.x + view.width / 2, y: view.y + view.height / 2 });

export interface ScreenBox {
    left: number;
    top: number;
    width: number;
    height: number;
}

export const toCanvasPoint = (view: View, box: ScreenBox, screen: Point): Point => ({
    x: view.x + ((screen.x - box.left) / box.width) * view.width,
    y: view.y + ((screen.y - box.top) / box.height) * view.height,
});

// Сколько единиц схемы приходится на один пиксель экрана.
export const canvasUnitsPerPixel = (view: View, box: ScreenBox): number => view.width / box.width;

export const distance = (first: Point, second: Point): number => Math.hypot(first.x - second.x, first.y - second.y);

export const midpoint = (first: Point, second: Point): Point => ({ x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 });

// Сдвигает видимую область ровно настолько, чтобы прямоугольник (место под фокусом) попал в неё.
export const revealBox = (view: View, canvas: CanvasSize, box: { x: number; y: number; size: number }): View => {
    const shiftX = Math.min(0, box.x - view.x) + Math.max(0, box.x + box.size - (view.x + view.width));
    const shiftY = Math.min(0, box.y - view.y) + Math.max(0, box.y + box.size - (view.y + view.height));
    return clampView({ ...view, x: view.x + shiftX, y: view.y + shiftY }, canvas);
};
