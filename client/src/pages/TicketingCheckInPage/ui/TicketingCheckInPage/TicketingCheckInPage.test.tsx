import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createReduxStore, ReduxStoreWithManager, StateSchema } from '@/app/providers/StoreProvider';
import { RoleKey } from '@/entities/Role';
import { $apiPrivate } from '@/shared/api/api';
import TicketingCheckInPage from './TicketingCheckInPage';
import { toCheckInSessions, type CheckInOutcome } from './ticketingCheckInApi';
import { isRepeatScan, noteSighting, REPEAT_GUARD_MS } from './useQrScanner';

jest.mock('@/shared/api/api', () => ({
    $api: { get: jest.fn() },
    $apiPrivate: { get: jest.fn(), post: jest.fn() },
    injectStore: jest.fn(),
    csrfActions: { reset: jest.fn() },
}));

const getMock = $apiPrivate.get as jest.Mock;
const postMock = $apiPrivate.post as jest.Mock;

const events = [{
    title: 'Весенний концерт',
    sessions: [
        { id: 7, startsAt: '2027-03-01T19:00:00.000Z', status: 'ON_SALE' },
        { id: 8, startsAt: '2027-03-02T19:00:00.000Z', status: 'DRAFT' },
        { id: 9, startsAt: '2027-03-03T19:00:00.000Z', status: 'CLOSED' },
    ],
}];

const ticket = {
    id: 31, shortCode: '1A0795DE', usedAt: '2027-03-01T18:40:05.000Z',
    seat: { sectionLabel: 'Балкон', rowLabel: '2', seatLabel: '9', categoryName: 'VIP' },
    orderNumber: 'T-7K2M9QXA', buyerName: 'Anna de Vries',
};

const admitted: CheckInOutcome = { result: 'OK', ticket };

function renderPage() {
    const initialState = {
        user: { _inited: true, authData: { id: '1', username: 'denis', email: 'd@example.com', role: RoleKey.ADMIN } },
    } as StateSchema;
    const store = createReduxStore(initialState) as ReduxStoreWithManager;
    return render(
        <Provider store={store}>
            <MemoryRouter>
                <TicketingCheckInPage />
            </MemoryRouter>
        </Provider>,
    );
}

const openSession = async () => {
    renderPage();
    expect(await screen.findAllByRole('option', { name: /Весенний концерт/ })).toHaveLength(2);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '7' } });
    await screen.findByLabelText('Код билета');
};

const checkCode = (code: string) => {
    fireEvent.change(screen.getByLabelText('Код билета'), { target: { value: code } });
    fireEvent.click(screen.getByRole('button', { name: 'Проверить' }));
};

beforeEach(() => {
    jest.clearAllMocks();
    getMock.mockImplementation((url: string) => Promise.resolve({ data: url.endsWith('/events') ? { items: events } : { total: 40, used: 12 } }));
    postMock.mockResolvedValue({ data: admitted });
});

test('only sessions that can have an entrance are offered', () => {
    const sessions = toCheckInSessions(events);
    expect(sessions.map((session) => session.id)).toEqual([7, 9]);
    expect(sessions[0].label).toContain('Весенний концерт — ');
});

test('choosing a session shows how many have entered', async () => {
    await openSession();

    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/ticketing/admin/check-in/sessions/7/stats'));
    expect(await screen.findByRole('status')).toHaveTextContent('12 / 40');
});

test('a typed code admits the ticket and shows the seat and the buyer', async () => {
    await openSession();

    checkCode(' 1a0795de ');

    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/check-in/scan', { sessionId: 7, code: '1a0795de' }));
    const result = await screen.findByRole('alert');
    expect(result).toHaveTextContent('Проход разрешён');
    expect(result).toHaveTextContent('Балкон, ряд 2, место 9 · VIP');
    expect(result).toHaveTextContent('Anna de Vries');
    expect(result).toHaveTextContent('T-7K2M9QXA · 1A0795DE');
    expect(screen.getByLabelText('Код билета')).toHaveValue('');
});

test.each([
    ['ALREADY_USED', 'Билет уже использован'],
    ['VOID', 'Билет аннулирован'],
    ['WRONG_SESSION', 'Билет на другой сеанс'],
    ['NOT_FOUND', 'Билет не найден'],
])('a %s ticket is refused in words and cannot be undone', async (result, title) => {
    postMock.mockResolvedValue({ data: { result, ticket: result === 'ALREADY_USED' ? ticket : null } });
    await openSession();

    checkCode('1A0795DE');

    expect(await screen.findByRole('alert')).toHaveTextContent(title);
    expect(screen.queryByRole('button', { name: 'Отменить проход' })).not.toBeInTheDocument();
});

test('an already used ticket says when it entered', async () => {
    postMock.mockResolvedValue({ data: { result: 'ALREADY_USED', ticket } });
    await openSession();

    checkCode('1A0795DE');

    expect(await screen.findByRole('alert')).toHaveTextContent(/Проход отмечен в \d\d:\d\d:\d\d/);
});

test('an admission is undone and the counter is read again', async () => {
    await openSession();
    checkCode('1A0795DE');
    await screen.findByRole('alert');
    postMock.mockResolvedValue({ data: null });

    fireEvent.click(screen.getByRole('button', { name: 'Отменить проход' }));

    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/check-in/tickets/31/undo'));
    await waitFor(() => expect(screen.queryByText('Проход разрешён')).not.toBeInTheDocument());
    expect(getMock.mock.calls.filter(([url]) => String(url).endsWith('/stats')).length).toBeGreaterThanOrEqual(3);
});

test('a lost connection is not shown as a refusal', async () => {
    postMock.mockRejectedValue(new Error('Network Error'));
    await openSession();

    checkCode('1A0795DE');

    expect(await screen.findByRole('alert')).toHaveTextContent('Нет связи с сервером. Проход не отмечен — повторите.');
    expect(screen.queryByText('Билет не найден')).not.toBeInTheDocument();
});

test('a short code cannot be submitted and a browser without a QR detector offers manual entry', async () => {
    await openSession();

    fireEvent.change(screen.getByLabelText('Код билета'), { target: { value: '1A07' } });
    expect(screen.getByRole('button', { name: 'Проверить' })).toBeDisabled();
    expect(screen.getByText(/не умеет сканировать QR-код камерой/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Сканировать камерой' })).not.toBeInTheDocument();
});

test('a ticket held in front of the camera is not sent again until the guard passes', () => {
    const seen = { code: 'v1.abc', at: 1_000 };
    expect(isRepeatScan(seen, 'v1.abc', 1_000 + REPEAT_GUARD_MS - 1)).toBe(true);
    expect(isRepeatScan(seen, 'v1.abc', 1_000 + REPEAT_GUARD_MS)).toBe(false);
    expect(isRepeatScan(seen, 'v1.other', 1_500)).toBe(false);
    expect(isRepeatScan(null, 'v1.abc', 1_500)).toBe(false);
});

test('a ticket kept in front of the camera is checked once, however long it stays there', () => {
    let seen = null as ReturnType<typeof noteSighting>['seen'] | null;
    const sent: number[] = [];
    // Кадр каждые 300 мс в течение 12 секунд: билет всё это время в кадре.
    for (let now = 0; now <= 12_000; now += 300) {
        const sighting = noteSighting(seen, 'v1.abc', now);
        seen = sighting.seen;
        if (sighting.isNew) sent.push(now);
    }
    expect(sent).toEqual([0]);

    // Билет убрали; тот же код снова показан позже защитного интервала — это новая проверка.
    expect(noteSighting(seen, 'v1.abc', 12_000 + REPEAT_GUARD_MS).isNew).toBe(true);
    expect(noteSighting(seen, 'v1.other', 12_100).isNew).toBe(true);
});
