import { fetchConfig } from '../api';
import { HEIGHT, isAllowedOrigin, isHello, SCROLL, type FrameMessage } from './protocol';

// Сторона витрины. Во фрейме чужого сайта она сообщает сайту свою высоту, чтобы фрейм
// растягивался без внутренней прокрутки. Высоту получает только сайт из списка сервера,
// и только после того, как сам поздоровался.

const EMBEDDED_CLASS = 'embedded';
// Во фрейме поля задаёт страница сайта: собственные поля витрины дали бы двойной отступ.
const FRAMED_CLASS = 'framed';

export interface EmbedLink {
    // Экран сменился: сайту стоит показать верх фрейма.
    screenChanged(): void;
}

const NO_EMBED: EmbedLink = { screenChanged: () => {} };

interface HostLink {
    origin: string;
    post(message: FrameMessage): void;
}

const observeHeight = (host: HostLink) => {
    let reported = 0;
    const report = () => {
        const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
        if (height === reported) return;
        reported = height;
        host.post({ type: HEIGHT, height });
    };
    new ResizeObserver(report).observe(document.documentElement);
    report();
};

// Всё, что витрине нужно от собственного окна: родитель и входящие сообщения.
export interface FrameWindow {
    parent: { postMessage(message: unknown, targetOrigin: string): void };
    addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
}

export const connectToHost = (frameWindow: FrameWindow = window): EmbedLink => {
    const parent: unknown = frameWindow.parent;
    if (parent === frameWindow) return NO_EMBED;
    document.documentElement.classList.add(FRAMED_CLASS);
    let host: HostLink | null = null;
    const allowedOrigins = fetchConfig().then((config) => config.embedOrigins).catch(() => [] as string[]);

    frameWindow.addEventListener('message', (event) => {
        if (host || event.source !== parent || !isHello(event.data)) return;
        void allowedOrigins.then((allowed) => {
            if (host || !isAllowedOrigin(event.origin, allowed)) return;
            host = { origin: event.origin, post: (message) => frameWindow.parent.postMessage(message, event.origin) };
            // Высотой управляет сайт: собственная прокрутка фрейма больше не нужна.
            document.documentElement.classList.add(EMBEDDED_CLASS);
            observeHeight(host);
        });
    });

    return { screenChanged: () => host?.post({ type: SCROLL }) };
};
