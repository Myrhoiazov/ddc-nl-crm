import { createTestContext } from '../context.testHelpers';
import { testSeat, testSession } from '../map/session.testHelpers';
import { showSession } from './session';

const openLayout = () => {
    const container = document.createElement('main');
    const context = createTestContext('en');
    const seats = [
        testSeat(3, { rowLabel: '0', seatLabel: '16', x: 40 }),
        testSeat(7, { rowLabel: '0', seatLabel: '15', x: 120, status: 'TAKEN' }),
    ];
    showSession(container, context, testSession({ seats }));
    return { container, context };
};

test('the map labels the physical row and the seats beside a gap with their actual numbers', () => {
    const { container, context } = openLayout();
    const map = container.querySelector('svg[aria-label="Seating plan"]');
    const seatNodes = Array.from(map?.querySelectorAll('[data-seat-id]') ?? []);
    const numbers = Array.from(map?.querySelectorAll('text') ?? []);

    expect(numbers.map((node) => node.textContent)).toEqual(['0', '16', '15']);
    expect(seatNodes.map((node) => node.querySelector('rect')?.getAttribute('x'))).toEqual(['40', '120']);
    expect(seatNodes[1].getAttribute('aria-disabled')).toBe('true');
    context.scope.dispose();
});

test('a gap has no seat to choose and the numbered unavailable seat stays disabled', () => {
    const { container, context } = openLayout();
    const map = container.querySelector('svg[aria-label="Seating plan"]');
    const blockedSeat = map?.querySelector('[aria-label^="Row 0, seat 15,"]');
    const blockedListButton = container.querySelector<HTMLButtonElement>('.seat-list button[aria-label^="Row 0, seat 15,"]');

    map?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 80, clientY: 40 }));
    blockedSeat?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    blockedListButton?.click();

    expect(blockedListButton?.disabled).toBe(true);
    expect(container.querySelector('.selection__empty')).not.toBeNull();
    context.scope.dispose();
});
