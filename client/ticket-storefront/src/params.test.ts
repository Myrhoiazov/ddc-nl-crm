import { buildStorefrontQuery, isDarkTheme, readStorefrontParams, resolveLocale } from './params';

test('reads the event, language and theme from the shortcode query', () => {
    expect(readStorefrontParams('?event=spring-gala-1a2b3c4d&lang=uk&theme=dark')).toEqual({
        eventSlug: 'spring-gala-1a2b3c4d', sessionId: null, step: 'seats', locale: 'uk', theme: 'dark',
    });
});

test('the cart is a step of a session', () => {
    const params = readStorefrontParams('?event=spring-gala&session=7&step=cart&lang=en');
    expect([params.sessionId, params.step]).toEqual([7, 'cart']);
    expect(readStorefrontParams('?session=7&step=admin').step).toBe('seats');
    expect(buildStorefrontQuery(params, 7, 'cart')).toBe('?event=spring-gala&session=7&step=cart&lang=en');
});

test('a session id must be a positive integer', () => {
    expect(readStorefrontParams('?session=42').sessionId).toBe(42);
    expect(readStorefrontParams('?session=0').sessionId).toBeNull();
    expect(readStorefrontParams('?session=4.2').sessionId).toBeNull();
    expect(readStorefrontParams('?session=1e3').sessionId).toBeNull();
});

test('links between screens keep the language and an explicit theme', () => {
    const params = readStorefrontParams('?event=spring-gala&lang=ru&theme=dark');
    expect(buildStorefrontQuery(params, 7)).toBe('?event=spring-gala&session=7&lang=ru&theme=dark');
    expect(buildStorefrontQuery(readStorefrontParams('?event=spring-gala'), null)).toBe('?event=spring-gala&lang=nl');
});

test('falls back to Dutch for an unknown or missing language', () => {
    expect(resolveLocale(null)).toBe('nl');
    expect(resolveLocale('de')).toBe('nl');
    expect(resolveLocale('constructor')).toBe('nl');
    expect(resolveLocale('RU')).toBe('ru');
    expect(resolveLocale('en_US')).toBe('en');
    expect(resolveLocale('uk-UA')).toBe('uk');
});

test('rejects a slug the server would not accept', () => {
    expect(readStorefrontParams('').eventSlug).toBeNull();
    expect(readStorefrontParams('?event=Spring%20Gala').eventSlug).toBeNull();
    expect(readStorefrontParams('?event=../admin').eventSlug).toBeNull();
    expect(readStorefrontParams(`?event=${'a'.repeat(121)}`).eventSlug).toBeNull();
});

test('an explicit theme wins over the system preference', () => {
    expect(readStorefrontParams('?theme=neon').theme).toBe('auto');
    const standalone = (systemPrefersDark: boolean) => ({ systemPrefersDark, framed: false });
    expect(isDarkTheme('auto', standalone(true))).toBe(true);
    expect(isDarkTheme('auto', standalone(false))).toBe(false);
    expect(isDarkTheme('light', standalone(true))).toBe(false);
    expect(isDarkTheme('dark', standalone(false))).toBe(true);
});

test('inside a site frame the device theme is ignored unless the site asks for dark', () => {
    const framed = { systemPrefersDark: true, framed: true };
    expect(isDarkTheme('auto', framed)).toBe(false);
    expect(isDarkTheme('dark', framed)).toBe(true);
});
