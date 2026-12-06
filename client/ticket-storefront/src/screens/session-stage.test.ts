import { createTestContext } from '../context.testHelpers';
import { testSession } from '../map/session.testHelpers';
import { showSession } from './session';

test.each([
    ['TOP', 40, 100],
    ['BOTTOM', 40, 100],
] as const)('the stage is labelled and lies on the %s edge of the seats', (stageEdge, seatTop, seatBottom) => {
    const canvas = { width: 240, height: 150, seatSize: 28, stageEdge };
    const session = testSession({ canvas });
    session.seats[3].y = seatBottom - canvas.seatSize;
    const container = document.createElement('main');
    const context = createTestContext('en');
    showSession(container, context, session);

    const marker = container.querySelector('svg [role="img"][aria-label="Stage"]');
    const outline = marker?.querySelector('rect');
    expect(marker?.querySelector('text')?.textContent).toBe('Stage');
    expect(marker?.hasAttribute('data-seat-id')).toBe(false);
    const y = Number(outline?.getAttribute('y'));
    if (stageEdge === 'TOP') expect(y + Number(outline?.getAttribute('height'))).toBeLessThan(seatTop);
    else expect(y).toBeGreaterThan(seatBottom);
    context.scope.dispose();
});

test('a legacy map without a stage edge shows no stage', () => {
    const container = document.createElement('main');
    const context = createTestContext('en');
    showSession(container, context, testSession());

    expect(container.querySelector('svg [aria-label="Stage"]')).toBeNull();
    context.scope.dispose();
});
