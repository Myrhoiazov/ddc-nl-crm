import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createReduxStore, ReduxStoreWithManager, StateSchema } from '@/app/providers/StoreProvider';
import { RoleKey } from '@/entities/Role';
import { $apiPrivate } from '@/shared/api/api';
import TicketingEventsPage from './TicketingEventsPage';
import type { SessionDetail, TicketEvent } from './ticketingEventsApi';
import { buildSessionChanges } from './SessionEditForm';
import { isoToLocalInput, localInputToIso, parsePriceToCents } from './ticketingFormat';

jest.mock('@/shared/api/api', () => ({
    $api: { get: jest.fn() },
    $apiPrivate: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() },
    injectStore: jest.fn(),
    csrfActions: { reset: jest.fn() },
}));

const getMock = $apiPrivate.get as jest.Mock;
const postMock = $apiPrivate.post as jest.Mock;
const patchMock = $apiPrivate.patch as jest.Mock;
const deleteMock = $apiPrivate.delete as jest.Mock;

const categories = [{ id: 1, code: 'C1', name: 'VIP', colorSlot: 1 }];

const event: TicketEvent = {
    id: 3,
    slug: 'gala-ab12',
    title: 'Весенний концерт',
    description: null,
    status: 'DRAFT',
    sessions: [{
        id: 7,
        startsAt: '2027-03-01T19:00:00.000Z',
        status: 'DRAFT',
        currency: 'EUR',
        seatMap: { id: 9, name: 'Большой зал', version: 1, venue: { name: 'Театр' } },
        seatCounts: {},
    }],
};

const session: SessionDetail = {
    id: 7,
    startsAt: '2027-03-01T19:00:00.000Z',
    doorsAt: null,
    salesStartAt: null,
    salesEndAt: null,
    maxSeatsPerOrder: 8,
    status: 'DRAFT',
    currency: 'EUR',
    event: { id: 3, title: 'Весенний концерт' },
    prices: [{ categoryId: 1, priceCents: 4500 }],
    seats: [],
    seatMap: {
        id: 9,
        name: 'Большой зал',
        version: 1,
        canvas: { width: 160, height: 120, seatSize: 28 },
        categories,
        seats: [{ id: 1, categoryId: 1, rowLabel: '1', seatLabel: '1', x: 40, y: 40 }],
    },
};

const venues = [{ name: 'Театр', seatMaps: [{ id: 9, name: 'Большой зал', version: 1, status: 'PUBLISHED' }, { id: 10, name: 'Черновик', version: 2, status: 'DRAFT' }] }];

const respond = (url: string) => {
    if (url.endsWith('/events')) return { items: [event] };
    if (url.endsWith('/venues')) return { items: venues };
    if (url.includes('/seat-maps/')) return { categories };
    return session;
};

function renderPage() {
    const initialState = {
        user: { _inited: true, authData: { id: '1', username: 'denis', email: 'd@example.com', role: RoleKey.ADMIN } },
    } as StateSchema;
    const store = createReduxStore(initialState) as ReduxStoreWithManager;
    return render(
        <Provider store={store}>
            <MemoryRouter>
                <TicketingEventsPage />
            </MemoryRouter>
        </Provider>,
    );
}

beforeEach(() => {
    jest.clearAllMocks();
    getMock.mockImplementation((url: string) => Promise.resolve({ data: respond(url) }));
    postMock.mockResolvedValue({ data: { ...session, status: 'ON_SALE', seats: [{ seatId: 1, status: 'AVAILABLE', priceCents: 4500 }] } });
    patchMock.mockResolvedValue({ data: session });
    deleteMock.mockResolvedValue({ data: null });
});

const openSessionPanel = async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Весенний концерт' });
    fireEvent.click(screen.getByRole('button', { name: /2027/ }));
    await screen.findByRole('img', { name: 'Схема зала' });
};

const rejectWith = (reason: string) => Promise.reject(Object.assign(new Error('rejected'), { response: { data: { reason } } }));

test('lists events with their sessions', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Весенний концерт' })).toBeInTheDocument();
    expect(screen.getByText('Театр')).toBeInTheDocument();
    expect(screen.getByText('Черновик')).toBeInTheDocument();
    expect(getMock).toHaveBeenCalledWith('/ticketing/admin/events');
});

test('opens a draft session and opens the sale', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Весенний концерт' });

    fireEvent.click(screen.getByRole('button', { name: /2027/ }));
    expect(await screen.findByRole('img', { name: 'Схема зала' })).toBeInTheDocument();
    expect(screen.getByText(/VIP: /)).toHaveTextContent('45,00');

    fireEvent.click(screen.getByRole('button', { name: 'Открыть продажу' }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/sessions/7/publish'));
    expect(await screen.findByRole('button', { name: 'Поставить на паузу' })).toBeInTheDocument();
});

test('creates a session with prices converted to cents and only published seat maps offered', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Весенний концерт' });

    fireEvent.click(screen.getByRole('button', { name: 'Новый сеанс' }));
    expect(screen.queryByRole('option', { name: /Черновик/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '9' } });
    fireEvent.change(await screen.findByLabelText('VIP, €'), { target: { value: '45,50' } });
    fireEvent.change(screen.getByLabelText('Дата и время начала'), { target: { value: '2027-03-01T19:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Создать сеанс' }));

    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/events/3/sessions', {
        seatMapId: 9,
        startsAt: new Date('2027-03-01T19:00').toISOString(),
        prices: [{ categoryId: 1, priceCents: 4550 }],
    }));
});

test('parsePriceToCents accepts euro amounts and rejects anything else', () => {
    expect(parsePriceToCents('25')).toBe(2500);
    expect(parsePriceToCents(' 25,5 ')).toBe(2550);
    expect(parsePriceToCents('19.99')).toBe(1999);
    expect(parsePriceToCents('0')).toBe(0);
    expect(parsePriceToCents('')).toBeNull();
    expect(parsePriceToCents('-5')).toBeNull();
    expect(parsePriceToCents('12.345')).toBeNull();
    expect(parsePriceToCents('abc')).toBeNull();
});

test('localInputToIso rejects an empty or invalid value', () => {
    expect(localInputToIso('')).toBeNull();
    expect(localInputToIso('nonsense')).toBeNull();
    expect(localInputToIso('2027-03-01T19:00')).toBe(new Date('2027-03-01T19:00').toISOString());
});

test('an event shows its shortcode and visibility, and is renamed with a description', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Весенний концерт' });
    expect(screen.getByText('[ddc_tickets event="gala-ab12"]')).toBeInTheDocument();
    expect(screen.getByText('Не опубликовано')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Изменить' }));
    const [editTitle] = screen.getAllByLabelText('Название события');
    expect(editTitle).toHaveValue('Весенний концерт');
    fireEvent.change(editTitle, { target: { value: ' Летний концерт ' } });
    fireEvent.change(screen.getByLabelText('Описание для покупателей'), { target: { value: 'Два отделения' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(patchMock).toHaveBeenCalledWith('/ticketing/admin/events/3', { title: 'Летний концерт', description: 'Два отделения' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Сохранить' })).not.toBeInTheDocument());
});

test('a published event is hidden from buyers and a hidden one is shown again', async () => {
    getMock.mockImplementation((url: string) => Promise.resolve({
        data: url.endsWith('/events') ? { items: [{ ...event, status: 'PUBLISHED' }, { ...event, id: 4, title: 'Скрытый концерт', status: 'ARCHIVED', sessions: [] }] } : respond(url),
    }));
    renderPage();
    await screen.findByRole('heading', { name: 'Скрытый концерт' });
    expect(screen.getByText('Видно покупателям')).toBeInTheDocument();
    expect(screen.getByText('Скрыто от покупателей')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Скрыть от покупателей' }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/events/3/visibility', { hidden: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Показать покупателям' }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/events/4/visibility', { hidden: false }));
});

test('deleting an event needs a second, explicit click', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Весенний концерт' });

    fireEvent.click(screen.getByRole('button', { name: 'Удалить событие' }));
    expect(deleteMock).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog', { name: 'Удалить событие и все его сеансы?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Удалить событие' }));
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('/ticketing/admin/events/3'));
});

test('a session takes a new time, sales window and seat limit', async () => {
    await openSessionPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Изменить сеанс' }));
    fireEvent.change(screen.getByLabelText('Дата и время начала'), { target: { value: '2027-03-05T20:00' } });
    fireEvent.change(screen.getByLabelText('Окончание продаж'), { target: { value: '2027-03-05T18:00' } });
    fireEvent.change(screen.getByLabelText('Максимум мест в одном заказе'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(patchMock).toHaveBeenCalledWith('/ticketing/admin/sessions/7', {
        startsAt: new Date('2027-03-05T20:00').toISOString(),
        doorsAt: null,
        salesStartAt: null,
        salesEndAt: new Date('2027-03-05T18:00').toISOString(),
        maxSeatsPerOrder: 4,
    }));
});

test('deleting a session closes its panel', async () => {
    await openSessionPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Удалить сеанс' }));
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));

    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('/ticketing/admin/sessions/7'));
    await waitFor(() => expect(screen.queryByRole('img', { name: 'Схема зала' })).not.toBeInTheDocument());
});

test('a refusal because of orders is explained and nothing disappears', async () => {
    deleteMock.mockImplementation(() => rejectWith('HAS_ORDERS'));
    await openSessionPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Удалить сеанс' }));
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('По этому сеансу уже есть заказы');
    expect(screen.getByRole('img', { name: 'Схема зала' })).toBeInTheDocument();
});

test('session edit values are validated before they are sent', () => {
    const values = { startsAt: '2027-03-05T20:00', doorsAt: '', salesStartAt: '', salesEndAt: '', maxSeatsPerOrder: '8' };
    expect(buildSessionChanges(values)?.maxSeatsPerOrder).toBe(8);
    expect(buildSessionChanges({ ...values, startsAt: '' })).toBeNull();
    expect(buildSessionChanges({ ...values, maxSeatsPerOrder: '0' })).toBeNull();
    expect(buildSessionChanges({ ...values, maxSeatsPerOrder: '21' })).toBeNull();
    expect(buildSessionChanges({ ...values, maxSeatsPerOrder: '2.5' })).toBeNull();
});

test('isoToLocalInput is the inverse of localInputToIso', () => {
    expect(isoToLocalInput(localInputToIso('2027-03-01T19:00'))).toBe('2027-03-01T19:00');
    expect(isoToLocalInput(null)).toBe('');
    expect(isoToLocalInput('nonsense')).toBe('');
});
