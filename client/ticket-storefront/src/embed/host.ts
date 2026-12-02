import { HELLO, readFrameMessage, type FrameMessage } from './protocol';

// Сторона сайта: этот файл собирается в /tickets/embed.js и подключается шорткодом WordPress.
// Он подгоняет высоту фрейма витрины под её содержимое. Сообщения принимаются только от окна
// самого фрейма и только с origin, откуда фрейм загружен.

const FRAME_SELECTOR = 'iframe[data-ddc-tickets]';
const HELLO_ATTEMPTS = 20;
const HELLO_INTERVAL_MS = 500;
const SCROLL_MARGIN_PX = 16;

const applyMessage = (frame: HTMLIFrameElement, message: FrameMessage) => {
    if (message.type === 'ddc-tickets:height') {
        const height = `${message.height}px`;
        // Без перезаписи того же значения страница не дёргается.
        if (frame.style.height !== height) frame.style.height = height;
        return;
    }
    // Новый экран витрины начинается сверху: если верх фрейма ушёл за экран, страница его показывает.
    if (frame.getBoundingClientRect().top < 0) {
        window.scrollTo({ top: window.scrollY + frame.getBoundingClientRect().top - SCROLL_MARGIN_PX });
    }
};

// Витрина могла ещё не загрузиться: приветствие повторяется, пока она не ответит.
const greet = (frame: HTMLIFrameElement, origin: string, isConnected: () => boolean) => {
    let attempts = 0;
    const timer = window.setInterval(() => {
        attempts += 1;
        if (isConnected() || attempts > HELLO_ATTEMPTS) {
            window.clearInterval(timer);
            return;
        }
        frame.contentWindow?.postMessage({ type: HELLO }, origin);
    }, HELLO_INTERVAL_MS);
};

const connectFrame = (frame: HTMLIFrameElement) => {
    const origin = new URL(frame.src, window.location.href).origin;
    let connected = false;
    window.addEventListener('message', (event) => {
        if (event.origin !== origin || event.source !== frame.contentWindow) return;
        const message = readFrameMessage(event.data);
        if (!message) return;
        connected = true;
        applyMessage(frame, message);
    });
    greet(frame, origin, () => connected);
};

const connectAll = () => {
    document.querySelectorAll<HTMLIFrameElement>(`${FRAME_SELECTOR}:not([data-ddc-tickets-ready])`).forEach((frame) => {
        frame.setAttribute('data-ddc-tickets-ready', '');
        connectFrame(frame);
    });
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', connectAll);
else connectAll();
