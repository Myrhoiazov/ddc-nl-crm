import { createTestContext, mockFetch } from '../context.testHelpers';
import { POLL_INTERVAL_MS } from '../map/polling';
import { testSeat, testSession } from '../map/session.testHelpers';
import { renderSessionScreen, showSession } from './session';

const clickSeat = (container: HTMLElement, seatId: number) => {
    container.querySelector(`[data-seat-id="${seatId}"]`)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
};

const seat = (container: HTMLElement, seatId: number) => container.querySelector(`[data-seat-id="${seatId}"]`);

const open = (session = testSession()) => {
    const container = document.createElement('main');
    const context = createTestContext('en');
    showSession(container, context, session);
    return { container, context };
};

afterEach(() => { jest.useRealTimers(); });

test('seats carry a spoken label with row, seat, category, price and status', () => {
    const { container, context } = open();

    expect(seat(container, 1)?.getAttribute('aria-label')).toBe('Row 1, seat 1, VIP, €45.00, available');
    expect(seat(container, 4)?.getAttribute('aria-label')).toBe('Row 1, seat 4, Standard, €25.00, taken');
    expect(seat(container, 4)?.getAttribute('aria-disabled')).toBe('true');
    expect(seat(container, 4)?.classList.contains('seat--taken')).toBe(true);
    context.scope.dispose();
});

test('choosing seats updates the plan, the list and the total', () => {
    const { container, context } = open();

    clickSeat(container, 1);
    clickSeat(container, 3);

    expect(seat(container, 1)?.getAttribute('aria-pressed')).toBe('true');
    expect(seat(container, 1)?.getAttribute('aria-label')).toContain('selected');
    expect(container.querySelector('.selection__total')?.textContent).toBe('2 seats selectedTotal €70.00');

    container.querySelector<HTMLButtonElement>('.selection__remove')?.click();
    expect(seat(container, 1)?.getAttribute('aria-pressed')).toBe('false');
    expect(container.querySelector('.selection__total')?.textContent).toBe('1 seat selectedTotal €25.00');
    context.scope.dispose();
});

test('a taken seat cannot be chosen and the order limit is explained', () => {
    const { container, context } = open();

    clickSeat(container, 4);
    expect(container.querySelector('.selection__empty')).not.toBeNull();

    clickSeat(container, 1);
    clickSeat(container, 2);
    clickSeat(container, 3);

    expect(seat(container, 3)?.getAttribute('aria-pressed')).toBe('false');
    expect(container.querySelector('[role="status"]')?.textContent).toBe('You can choose at most 2 seats per order.');
    context.scope.dispose();
});

test('nothing can be chosen when sales are closed', () => {
    const { container, context } = open(testSession({ salesOpen: false }));

    clickSeat(container, 1);

    expect(container.querySelector('.selection__empty')).not.toBeNull();
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Ticket sales for this performance are closed.');
    context.scope.dispose();
});

test('a seat taken by another buyer leaves the selection with a notice', async () => {
    jest.useFakeTimers();
    const { container, context } = open();
    clickSeat(container, 1);
    clickSeat(container, 2);
    const fetchMock = mockFetch(200, testSession({ seats: [testSeat(1), testSeat(2, { status: 'TAKEN' }), testSeat(3), testSeat(4)] }));

    await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS);

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/ticketing/public/sessions/7');
    expect(seat(container, 2)?.classList.contains('seat--taken')).toBe(true);
    expect(seat(container, 4)?.classList.contains('seat--available')).toBe(true);
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
        'No longer available and removed from your selection: Row 1, seat 2.',
    );
    expect(container.querySelector('.selection__total')?.textContent).toContain('1 seat selected');
    context.scope.dispose();
});

test('leaving the screen stops polling', async () => {
    jest.useFakeTimers();
    const { context } = open();
    const fetchMock = mockFetch(200, testSession());

    context.scope.dispose();
    await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);

    expect(fetchMock).not.toHaveBeenCalled();
});

test('zoom buttons change the visible part of the hall and reset restores it', () => {
    const { container, context } = open();
    const map = container.querySelector('svg');
    const [zoomIn, , reset] = [...container.querySelectorAll<HTMLButtonElement>('.map-toolbar button')];

    zoomIn.click();
    expect(map?.getAttribute('viewBox')).toBe('40 20 160 80');
    reset.click();
    expect(map?.getAttribute('viewBox')).toBe('0 0 240 120');
    context.scope.dispose();
});

test('a missing session explains itself and a result after leaving is ignored', async () => {
    mockFetch(404, {});
    const container = document.createElement('main');
    await renderSessionScreen(container, createTestContext('en'), 99);
    expect(container.querySelector('h1')?.textContent).toBe('Performance not found');

    mockFetch(200, testSession());
    const left = createTestContext('en');
    const pending = renderSessionScreen(container, left, 7);
    left.scope.dispose();
    await pending;
    expect(container.querySelector('svg')).toBeNull();
});

const listButton = (container: HTMLElement, label: string) => (
    [...container.querySelectorAll<HTMLButtonElement>('.seat-list button')].find((button) => button.getAttribute('aria-label')?.startsWith(label))
);

const press = (target: Element | null, key: string) => {
    target?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
};

test('the list offers every seat as a labelled button and skips taken ones', () => {
    const { container, context } = open();
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.seat-list button')];

    expect(container.querySelector('.seat-row__heading')?.textContent).toBe('Row 1');
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
        'Row 1, seat 1, VIP, €45.00, available',
        'Row 1, seat 2, VIP, €45.00, available',
        'Row 1, seat 3, Standard, €25.00, available',
        'Row 1, seat 4, Standard, €25.00, taken',
    ]);
    expect(buttons.map((button) => button.disabled)).toEqual([false, false, false, true]);
    expect(buttons[3].textContent).toBe('4×');
    context.scope.dispose();
});

test('switching between the plan and the list keeps the selection', () => {
    const { container, context } = open();
    const [mapButton, listSwitch] = [...container.querySelectorAll<HTMLButtonElement>('.view-switch button')];
    const mapPanel = container.querySelector<HTMLElement>('.map-panel');
    const list = container.querySelector<HTMLElement>('.seat-list');
    expect([mapPanel?.hidden, list?.hidden]).toEqual([false, true]);

    clickSeat(container, 1);
    listSwitch.click();
    expect([mapPanel?.hidden, list?.hidden, listSwitch.getAttribute('aria-pressed')]).toEqual([true, false, 'true']);
    expect(listButton(container, 'Row 1, seat 1')?.getAttribute('aria-pressed')).toBe('true');

    listButton(container, 'Row 1, seat 3')?.click();
    mapButton.click();
    expect(seat(container, 3)?.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.selection__total')?.textContent).toContain('2 seats selected');
    context.scope.dispose();
});

test('a list button keeps keyboard focus while its state changes', () => {
    const { container, context } = open();
    document.body.append(container);
    const button = listButton(container, 'Row 1, seat 2');

    button?.focus();
    button?.click();

    expect(document.activeElement).toBe(button);
    expect(button?.textContent).toBe('2✓');
    container.remove();
    context.scope.dispose();
});

test('each choice is announced once with the seat, its state and the count', () => {
    const { container, context } = open();
    const announcer = container.querySelector('.visually-hidden[role="status"]');

    clickSeat(container, 1);
    expect(announcer?.textContent).toBe('Row 1, seat 1, selected. 1 seat selected.');
    clickSeat(container, 1);
    expect(announcer?.textContent).toBe('Row 1, seat 1, available. 0 seats selected.');
    context.scope.dispose();
});

test('the plan is operable with arrow keys, Enter and Space', () => {
    const { container, context } = open();
    document.body.append(container);
    const tabStops = () => [...container.querySelectorAll('.seat[tabindex="0"]')].map((node) => node.getAttribute('data-seat-id'));
    expect(tabStops()).toEqual(['1']);

    seat(container, 1)?.dispatchEvent(new FocusEvent('focus'));
    press(seat(container, 1), 'ArrowRight');
    expect(tabStops()).toEqual(['2']);
    expect(document.activeElement).toBe(seat(container, 2));

    press(seat(container, 2), 'Enter');
    expect(seat(container, 2)?.getAttribute('aria-pressed')).toBe('true');
    press(seat(container, 2), ' ');
    expect(seat(container, 2)?.getAttribute('aria-pressed')).toBe('false');
    container.remove();
    context.scope.dispose();
});

test('a shown screen reports itself so focus can move to its heading', () => {
    const { container, context } = open();
    expect(context.onShown).toHaveBeenCalledWith(container);
    context.scope.dispose();
});
