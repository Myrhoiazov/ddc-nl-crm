// Протокол между страницей сайта и витриной во фрейме (docs/ticketing/EMBEDDING.md).
// Сайт здоровается первым; витрина отвечает только сайту из разрешённого списка.

export const HELLO = 'ddc-tickets:hello';
export const HEIGHT = 'ddc-tickets:height';
export const SCROLL = 'ddc-tickets:scroll';

export type FrameMessage =
    | { type: typeof HEIGHT; height: number }
    | { type: typeof SCROLL };

const MIN_HEIGHT = 100;
const MAX_HEIGHT = 20_000;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

export const isHello = (data: unknown): boolean => isRecord(data) && data.type === HELLO;

// Высота из чужого окна — недоверенное число: принимается только разумный диапазон.
export const readFrameMessage = (data: unknown): FrameMessage | null => {
    if (!isRecord(data)) return null;
    if (data.type === SCROLL) return { type: SCROLL };
    const height = data.type === HEIGHT ? data.height : null;
    const valid = typeof height === 'number' && Number.isFinite(height) && height >= MIN_HEIGHT && height <= MAX_HEIGHT;
    return valid ? { type: HEIGHT, height: Math.ceil(height) } : null;
};

export const isAllowedOrigin = (origin: string, allowed: string[]): boolean => allowed.includes(origin);
