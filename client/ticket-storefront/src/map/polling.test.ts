import { MAX_POLL_INTERVAL_MS, nextPollDelay, POLL_INTERVAL_MS, startPolling } from './polling';

const MAP_RATE_LIMIT_PER_MINUTE = 120;

test('one buyer uses a small share of the per-IP map limit', () => {
    const requestsPerMinute = 60_000 / POLL_INTERVAL_MS;
    expect(MAP_RATE_LIMIT_PER_MINUTE / requestsPerMinute).toBeGreaterThanOrEqual(30);
});

test('failures back off and a success restores the normal pace', () => {
    expect(nextPollDelay(POLL_INTERVAL_MS, 'failed')).toBe(POLL_INTERVAL_MS * 2);
    expect(nextPollDelay(MAX_POLL_INTERVAL_MS, 'failed')).toBe(MAX_POLL_INTERVAL_MS);
    expect(nextPollDelay(MAX_POLL_INTERVAL_MS, 'ok')).toBe(POLL_INTERVAL_MS);
});

test('polling pauses in a hidden tab and stops for good', async () => {
    jest.useFakeTimers();
    let hidden = false;
    const poll = jest.fn().mockResolvedValue('ok');
    const poller = startPolling({ poll, isHidden: () => hidden });

    await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(poll).toHaveBeenCalledTimes(1);

    hidden = true;
    await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(poll).toHaveBeenCalledTimes(1);

    hidden = false;
    await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(poll).toHaveBeenCalledTimes(2);

    poller.stop();
    await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5);
    expect(poll).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
});
