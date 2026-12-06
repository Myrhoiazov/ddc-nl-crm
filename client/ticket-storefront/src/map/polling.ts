// Обновление занятости. Лимит карты — 120 запросов в минуту на IP: один покупатель тратит
// три, поэтому за общим NAT одновременно помещаются десятки покупателей.

export const POLL_INTERVAL_MS = 20_000;
export const MAX_POLL_INTERVAL_MS = 160_000;

export type PollOutcome = 'ok' | 'failed';

// Отказ (в том числе 429) удваивает паузу, успешный ответ возвращает обычный ритм.
export const nextPollDelay = (previousDelay: number, outcome: PollOutcome): number => (
    outcome === 'ok' ? POLL_INTERVAL_MS : Math.min(previousDelay * 2, MAX_POLL_INTERVAL_MS)
);

export interface Poller {
    stop(): void;
}

export interface PollerOptions {
    poll: () => Promise<PollOutcome>;
    isHidden: () => boolean;
}

// В фоновой вкладке запросы не отправляются: таймер только перезаводится.
export const startPolling = ({ poll, isHidden }: PollerOptions): Poller => {
    let delay = POLL_INTERVAL_MS;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    const tick = async () => {
        if (stopped) return;
        if (!isHidden()) delay = nextPollDelay(delay, await poll());
        if (!stopped) timer = setTimeout(() => { void tick(); }, delay);
    };

    timer = setTimeout(() => { void tick(); }, delay);
    return { stop: () => { stopped = true; clearTimeout(timer); } };
};
