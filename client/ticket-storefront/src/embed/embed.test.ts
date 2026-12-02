import { mockFetch } from '../context.testHelpers';
import { connectToHost } from './frame';
import { HEIGHT, HELLO, isAllowedOrigin, isHello, readFrameMessage, SCROLL } from './protocol';

const SITE = 'https://talentcenterddc.nl';
const STOREFRONT = 'https://crm.example.test';
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

test('frame messages are validated before use', () => {
    expect(readFrameMessage({ type: HEIGHT, height: 812.4 })).toEqual({ type: HEIGHT, height: 813 });
    expect(readFrameMessage({ type: SCROLL })).toEqual({ type: SCROLL });
    expect(readFrameMessage({ type: HEIGHT, height: '900' })).toBeNull();
    expect(readFrameMessage({ type: HEIGHT, height: 5 })).toBeNull();
    expect(readFrameMessage({ type: HEIGHT, height: 1e9 })).toBeNull();
    expect(readFrameMessage({ type: HEIGHT, height: Number.NaN })).toBeNull();
    expect(readFrameMessage({ type: 'other' })).toBeNull();
    expect(readFrameMessage('ddc-tickets:height')).toBeNull();
    expect(readFrameMessage(null)).toBeNull();
    expect(isHello({ type: HELLO })).toBe(true);
    expect(isHello({ type: HEIGHT })).toBe(false);
    expect(isAllowedOrigin(SITE, [SITE])).toBe(true);
    expect(isAllowedOrigin('https://talentcenterddc.nl.evil.example', [SITE])).toBe(false);
});

// Окно витрины во фрейме: родитель — другое окно, сообщения приходят через dispatch.
const createFrameWindow = () => {
    const target = new EventTarget();
    const parent = { postMessage: jest.fn() };
    const frameWindow = Object.assign(target, { parent });
    const receive = (data: unknown, origin: string, source: unknown = parent) => {
        const event = new MessageEvent('message', { data, origin });
        Object.defineProperty(event, 'source', { value: source });
        target.dispatchEvent(event);
    };
    return { frameWindow, parent, receive };
};

const withResizeObserver = () => {
    const observe = jest.fn();
    Object.defineProperty(globalThis, 'ResizeObserver', { value: jest.fn(() => ({ observe })), writable: true, configurable: true });
    jest.spyOn(document.documentElement, 'getBoundingClientRect').mockReturnValue({ height: 640.2 } as DOMRect);
};

const configWith = (embedOrigins: string[]) => mockFetch(200, { embedOrigins });

afterEach(() => {
    document.documentElement.classList.remove('embedded', 'framed');
    jest.restoreAllMocks();
});

test('a page opened on its own neither listens nor asks for config', () => {
    const fetchMock = configWith([SITE]);
    connectToHost(window).screenChanged();
    expect(fetchMock).not.toHaveBeenCalled();
});

test('the storefront reports its height only to an allowed site that said hello', async () => {
    withResizeObserver();
    configWith([SITE]);
    const { frameWindow, parent, receive } = createFrameWindow();
    const link = connectToHost(frameWindow);

    receive({ type: HELLO }, SITE);
    await flush();

    expect(parent.postMessage).toHaveBeenCalledWith({ type: HEIGHT, height: 641 }, SITE);
    expect(document.documentElement.classList.contains('embedded')).toBe(true);
    link.screenChanged();
    expect(parent.postMessage).toHaveBeenLastCalledWith({ type: SCROLL }, SITE);
});

test('a site outside the list, a foreign window and a non-hello message get no answer', async () => {
    withResizeObserver();
    configWith([SITE]);
    const { frameWindow, parent, receive } = createFrameWindow();
    const link = connectToHost(frameWindow);

    receive({ type: HELLO }, 'https://evil.example');
    receive({ type: HELLO }, SITE, { postMessage: jest.fn() });
    receive({ type: HEIGHT, height: 500 }, SITE);
    await flush();
    link.screenChanged();

    expect(parent.postMessage).not.toHaveBeenCalled();
    expect(document.documentElement.classList.contains('embedded')).toBe(false);
    expect(document.documentElement.classList.contains('framed')).toBe(true);
});

test('without a readable config nobody is trusted', async () => {
    withResizeObserver();
    mockFetch(503, {});
    const { frameWindow, parent, receive } = createFrameWindow();
    connectToHost(frameWindow);

    receive({ type: HELLO }, SITE);
    await flush();

    expect(parent.postMessage).not.toHaveBeenCalled();
});

const loadHostScript = () => {
    const frame = document.createElement('iframe');
    frame.setAttribute('data-ddc-tickets', '');
    frame.src = `${STOREFRONT}/tickets/?event=gala`;
    document.body.replaceChildren(frame);
    jest.isolateModules(() => { jest.requireActual('./host'); });
    const receive = (data: unknown, origin: string, source: unknown = frame.contentWindow) => {
        const event = new MessageEvent('message', { data, origin });
        Object.defineProperty(event, 'source', { value: source });
        window.dispatchEvent(event);
    };
    return { frame, receive };
};

test('the site resizes the frame only for messages from the frame itself', () => {
    const { frame, receive } = loadHostScript();

    receive({ type: HEIGHT, height: 900 }, 'https://evil.example');
    receive({ type: HEIGHT, height: 900 }, STOREFRONT, window);
    receive({ type: HEIGHT, height: 99999 }, STOREFRONT);
    expect(frame.style.height).toBe('');

    receive({ type: HEIGHT, height: 900 }, STOREFRONT);
    expect(frame.style.height).toBe('900px');
});

test('the site greets the frame at the storefront origin until it answers', () => {
    jest.useFakeTimers();
    const { frame, receive } = loadHostScript();
    const postMessage = jest.spyOn(frame.contentWindow as Window, 'postMessage').mockImplementation(() => {});

    jest.advanceTimersByTime(1_000);
    expect(postMessage).toHaveBeenCalledWith({ type: HELLO }, STOREFRONT);
    const greetings = postMessage.mock.calls.length;

    receive({ type: HEIGHT, height: 700 }, STOREFRONT);
    jest.advanceTimersByTime(5_000);
    expect(postMessage.mock.calls.length).toBe(greetings);
    jest.useRealTimers();
});
