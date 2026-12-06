import type { SeatHold } from '../types';

// Таймер удержания. Остаток каждый раз считается от серверного срока, а не уменьшается на
// единицу: в фоновой вкладке браузер придерживает таймеры, и счётчик иначе бы отставал.

// Округление вниз: покупателю нельзя показывать время, которого на сервере уже нет.
export const remainingSeconds = (hold: Pick<SeatHold, 'expiresAt' | 'clockOffsetMs'>, deviceNow: number): number => (
    Math.max(0, Math.floor((Date.parse(hold.expiresAt) - (deviceNow + hold.clockOffsetMs)) / 1000))
);

export const formatCountdown = (seconds: number): string => (
    `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
);

// Экранному диктору остаток сообщается на этих отметках, а не каждую секунду.
export const ANNOUNCE_AT_SECONDS = [300, 120, 60, 30];

export const crossedMark = (previous: number, current: number): number | null => (
    ANNOUNCE_AT_SECONDS.find((mark) => previous > mark && current <= mark) ?? null
);
