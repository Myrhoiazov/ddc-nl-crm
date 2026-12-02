import path from 'path';

// Раздача витрины билетов backend-ом в разработке (server/public/tickets). Общий helmet запрещает
// встраивание CRM в чужие страницы; витрина — единственное исключение, и только для сайтов из
// TICKETING_FRAME_ANCESTORS. В проде тот же заголовок выставляет frontend-nginx.

type Env = Record<string, string | undefined>;

const SELF_ONLY = "'self'";
// http допустим только для локальной разработки: localhost и домены-заглушки .loc/.test/.local.
const LOCAL_HOST = '(?:localhost|[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:loc|test|local|localhost))';
const SOURCE_PATTERN = new RegExp(`^(?:'self'|'none'|https://[a-z0-9.*-]+(?::\\d{1,5})?|http://${LOCAL_HOST}(?::\\d{1,5})?)$`);

// Значение попадает в HTTP-заголовок: принимается только список корректных источников CSP.
export const readFrameAncestors = (env: Env = process.env): string => {
    const sources = (env.TICKETING_FRAME_ANCESTORS ?? '').trim().split(/\s+/).filter(Boolean);
    return sources.length > 0 && sources.every((source) => SOURCE_PATTERN.test(source)) ? sources.join(' ') : SELF_ONLY;
};

// Сайты, с которыми витрина во фрейме обменивается сообщениями (высота фрейма). Это тот же
// список, что и frame-ancestors, без ключевых слов CSP: 'self' — не чужой сайт.
export const readEmbedOrigins = (env: Env = process.env): string[] => (
    readFrameAncestors(env).split(' ').filter((source) => !source.startsWith("'") && !source.includes('*'))
);

export const withFrameAncestors = (policy: string, ancestors: string): string => {
    const kept = policy.split(';').map((directive) => directive.trim())
        .filter((directive) => directive && !directive.startsWith('frame-ancestors'));
    return [...kept, `frame-ancestors ${ancestors}`].join(';');
};

const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';

// Captcha на оформлении заказа — скрипт и фрейм Cloudflare Turnstile.
export const withSource = (policy: string, directive: string, source: string): string => policy
    .split(';')
    .map((part) => (part.trim().startsWith(`${directive} `) ? `${part.trim()} ${source}` : part.trim()))
    .filter(Boolean)
    .join(';');

export const isStorefrontFile = (filePath: string): boolean => (
    filePath.split(path.sep).slice(-2, -1)[0] === 'tickets'
);

interface HeaderTarget {
    getHeader(name: string): unknown;
    setHeader(name: string, value: string): unknown;
    removeHeader(name: string): void;
}

export const applyStorefrontHeaders = (res: HeaderTarget, filePath: string, env: Env = process.env): void => {
    if (!isStorefrontFile(filePath)) return;
    const helmetPolicy = String(res.getHeader('Content-Security-Policy') ?? '');
    const policy = withSource(withSource(helmetPolicy, 'script-src', TURNSTILE_ORIGIN), 'frame-src', TURNSTILE_ORIGIN);
    res.setHeader('Content-Security-Policy', withFrameAncestors(policy, readFrameAncestors(env)));
    // X-Frame-Options не умеет список сайтов и перекрыл бы frame-ancestors.
    res.removeHeader('X-Frame-Options');
    if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
};
