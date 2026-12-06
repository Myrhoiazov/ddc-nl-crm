import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createReduxStore, ReduxStoreWithManager, StateSchema } from '@/app/providers/StoreProvider';
import { RoleKey } from '@/entities/Role';
import { canRefundOrder, isRefundable, type TicketOrder as SessionOrder } from '@/entities/TicketOrder';
import { $apiPrivate } from '@/shared/api/api';
import TicketingEventsPage from './TicketingEventsPage';
import { summarizePaid } from './SessionBuyers';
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
    refundPolicyUrl: null,
    status: 'DRAFT',
    hasTicketImage: false,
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

const paidOrder: SessionOrder = {
    id: 11,
    number: 'T-7K2M9QXA',
    status: 'PAID',
    buyerName: 'Anna de Vries',
    buyerEmail: 'anna@example.com',
    buyerPhone: null,
    totalCents: 9000,
    refundedCents: 0,
    refunds: [],
    currency: 'EUR',
    createdAt: '2027-02-01T10:00:00.000Z',
    paidAt: '2027-02-01T10:02:00.000Z',
    items: [
        { id: 101, status: 'ACTIVE', sectionLabel: '', rowLabel: '1', seatLabel: '1', categoryName: 'VIP', priceCents: 4500, ticket: { shortCode: 'K7Q2M9XA', status: 'VALID' } },
        { id: 102, status: 'ACTIVE', sectionLabel: 'Балкон', rowLabel: '2', seatLabel: '5', categoryName: 'VIP', priceCents: 4500, ticket: { shortCode: 'B3D8W1ZT', status: 'USED' } },
    ],
};
const pendingOrder: SessionOrder = {
    ...paidOrder, id: 12, number: 'T-PEND0001', status: 'PENDING_PAYMENT', buyerName: 'Пётр Иванов', buyerEmail: 'petr@example.com', paidAt: null,
    totalCents: 4500, items: [{ id: 103, status: 'ACTIVE', sectionLabel: '', rowLabel: '3', seatLabel: '7', categoryName: 'VIP', priceCents: 4500, ticket: null }],
};
const respond = (url: string) => {
    if (url.endsWith('/orders')) return { items: [paidOrder, pendingOrder] };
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

test('previews the stage position and blocked seats before opening sales', async () => {
    const configuredSession: SessionDetail = {
        ...session,
        seatMap: {
            ...session.seatMap,
            canvas: { width: 160, height: 120, seatSize: 28, stageEdge: 'BOTTOM' },
            seats: [{ ...session.seatMap.seats[0], isDefaultBlocked: true }],
        },
    };
    getMock.mockImplementation((url: string) => Promise.resolve({ data: url.endsWith('/sessions/7') ? configuredSession : respond(url) }));

    await openSessionPanel();

    expect(screen.getByLabelText('VIP · 1-1 · заблокировано')).toBeInTheDocument();
    const diagram = screen.getByRole('img', { name: 'Схема зала' });
    expect(diagram.compareDocumentPosition(screen.getByText('Сцена'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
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

    await waitFor(() => expect(patchMock).toHaveBeenCalledWith('/ticketing/admin/events/3', { title: 'Летний концерт', description: 'Два отделения', refundPolicyUrl: '' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Сохранить' })).not.toBeInTheDocument());
});

test('an event gets its own refund policy link, and an insecure link is refused', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Весенний концерт' });
    fireEvent.click(screen.getByRole('button', { name: 'Изменить' }));
    const link = screen.getByLabelText('Ссылка на политику возвратов');

    fireEvent.change(link, { target: { value: 'http://site.example/retour' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Нужна ссылка, которая начинается с https://');
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeDisabled();

    fireEvent.change(link, { target: { value: ' https://site.example/retour ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(patchMock).toHaveBeenCalledWith('/ticketing/admin/events/3', {
        title: 'Весенний концерт', description: '', refundPolicyUrl: 'https://site.example/retour',
    }));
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

const openOnSaleSession = async () => {
    const onSale = { ...session, status: 'ON_SALE', seats: [{ seatId: 1, status: 'SOLD', priceCents: 4500 }] };
    getMock.mockImplementation((url: string) => Promise.resolve({ data: /\/sessions\/7$/.test(url) ? onSale : respond(url) }));
    await openSessionPanel();
};

test('a session lists its buyers with seats, ticket codes and the paid total', async () => {
    await openOnSaleSession();

    const buyers = await screen.findByRole('region', { name: 'Покупатели' });
    expect(getMock).toHaveBeenCalledWith('/ticketing/admin/sessions/7/orders');
    expect(await screen.findByText('Anna de Vries')).toBeInTheDocument();
    expect(buyers).toHaveTextContent('anna@example.com');
    expect(buyers).toHaveTextContent('T-7K2M9QXA');
    expect(buyers).toHaveTextContent('ряд 1, место 1');
    expect(buyers).toHaveTextContent('Балкон, ряд 2, место 5');
    expect(buyers).toHaveTextContent('K7Q2M9XA');
    expect(buyers).toHaveTextContent('B3D8W1ZT · использован');
    expect(buyers).toHaveTextContent('Куплено билетов');
});

test('unpaid orders stay out of the buyers list until asked for', async () => {
    await openOnSaleSession();
    await screen.findByText('Anna de Vries');
    expect(screen.queryByText('Пётр Иванов')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Показать неоплаченные заказы/ }));

    expect(screen.getByText('Пётр Иванов')).toBeInTheDocument();
    expect(screen.getByText('Ждёт оплаты')).toBeInTheDocument();
    expect(screen.getByText('билет не выпущен')).toBeInTheDocument();
});

test('tickets of a paid order can be sent again, unpaid orders have no such button', async () => {
    await openOnSaleSession();
    await screen.findByText('Anna de Vries');
    fireEvent.click(screen.getByRole('button', { name: /Показать неоплаченные заказы/ }));
    expect(screen.getAllByRole('button', { name: 'Отправить билеты ещё раз' })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Отправить билеты ещё раз' }));

    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/orders/11/resend'));
    expect(await screen.findByText('Письмо с билетами поставлено в очередь')).toBeInTheDocument();
});

test('a draft session has no buyers section and asks for no orders', async () => {
    await openSessionPanel();
    expect(screen.queryByRole('region', { name: 'Покупатели' })).not.toBeInTheDocument();
    expect(getMock).not.toHaveBeenCalledWith('/ticketing/admin/sessions/7/orders');
});

test('the paid summary counts only paid orders', () => {
    const summary = summarizePaid([paidOrder, pendingOrder]);
    expect([summary.paid.length, summary.other.length, summary.tickets, summary.totalCents]).toEqual([1, 1, 2, 9000]);
    expect(summarizePaid([]).tickets).toBe(0);

    const partly: SessionOrder = {
        ...paidOrder, status: 'PARTIALLY_REFUNDED', refundedCents: 4500,
        items: [paidOrder.items[0], { ...paidOrder.items[1], status: 'REFUNDED' }],
    };
    const afterRefund = summarizePaid([partly, { ...paidOrder, id: 13, status: 'REFUNDED', refundedCents: 9000 }]);
    expect([afterRefund.paid.length, afterRefund.other.length, afterRefund.tickets, afterRefund.totalCents]).toEqual([1, 1, 1, 4500]);
});

test('renaming an event refreshes the title in the open session panel', async () => {
    await openSessionPanel();
    getMock.mockImplementation((url: string) => Promise.resolve({
        data: /\/sessions\/7$/.test(url) ? { ...session, event: { id: 3, title: 'Летний концерт' } } : respond(url),
    }));

    fireEvent.click(screen.getByRole('button', { name: 'Изменить' }));
    fireEvent.change(screen.getAllByLabelText('Название события')[0], { target: { value: 'Летний концерт' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(await screen.findByRole('heading', { name: 'Летний концерт' })).toBeInTheDocument();
});

const openRefundForm = async () => {
    await openOnSaleSession();
    await screen.findByText('Anna de Vries');
    fireEvent.click(screen.getByRole('button', { name: 'Оформить возврат' }));
    return screen.getByRole('group', { name: 'Возврат по заказу' });
};

const confirmRefund = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Вернуть деньги' }));
    fireEvent.click(screen.getByRole('button', { name: 'Да, вернуть' }));
};

test('a refund offers every seat that can be returned and never a used ticket', async () => {
    const form = await openRefundForm();
    const boxes = [...form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];

    expect(boxes.map((box) => [box.checked, box.disabled])).toEqual([[true, false], [false, true]]);
    expect(form).toHaveTextContent('по билету уже прошли — вернуть нельзя');
    expect(isRefundable(paidOrder.items[0])).toBe(true);
    expect(isRefundable(paidOrder.items[1])).toBe(false);
    expect(canRefundOrder(pendingOrder)).toBe(false);
});

test('a refund needs a reason and a second click, then sends the chosen seats', async () => {
    await openRefundForm();
    expect(screen.getByRole('button', { name: 'Вернуть деньги' })).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Причина возврата'), { target: { value: ' Гость не придёт ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Вернуть деньги' }));
    expect(postMock).not.toHaveBeenCalledWith('/ticketing/admin/orders/11/refunds', expect.anything());
    fireEvent.click(screen.getByRole('button', { name: 'Да, вернуть' }));

    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/orders/11/refunds', { itemIds: [101], reason: 'Гость не придёт' }));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Возврат по заказу' })).not.toBeInTheDocument());
    expect(getMock.mock.calls.filter(([url]) => String(url).endsWith('/sessions/7/orders')).length).toBeGreaterThanOrEqual(2);
});

test('a refund refused by the server is explained and the form stays open', async () => {
    await openRefundForm();
    postMock.mockImplementation(() => rejectWith('TICKET_USED'));
    fireEvent.change(screen.getByLabelText('Причина возврата'), { target: { value: 'Отмена' } });

    confirmRefund();

    expect(await screen.findByText('По одному из билетов уже прошли на вход: его вернуть нельзя.')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Возврат по заказу' })).toBeInTheDocument();
});

test('an unfinished refund says the money was not returned and can be retried', async () => {
    const withFailedRefund: SessionOrder = {
        ...paidOrder, items: [{ ...paidOrder.items[0], status: 'REFUNDED' }, paidOrder.items[1]],
        refunds: [{ id: 21, status: 'FAILED', amountCents: 4500, reason: 'Гость не придёт', createdAt: '2027-02-02T10:00:00.000Z', completedAt: null }],
    };
    const onSale = { ...session, status: 'ON_SALE', seats: [{ seatId: 1, status: 'SOLD', priceCents: 4500 }] };
    getMock.mockImplementation((url: string) => {
        if (url.endsWith('/orders')) return Promise.resolve({ data: { items: [withFailedRefund] } });
        return Promise.resolve({ data: /\/sessions\/7$/.test(url) ? onSale : respond(url) });
    });
    await openSessionPanel();

    expect(await screen.findByText('деньги не возвращены')).toBeInTheDocument();
    expect(screen.getByText('возвращён')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить возврат' }));

    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/refunds/21/retry'));
});

test('cancelling a session asks first and tells that refunds are separate', async () => {
    await openOnSaleSession();

    fireEvent.click(screen.getByRole('button', { name: 'Отменить сеанс' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Деньги покупателям возвращаются отдельно');
    expect(postMock).not.toHaveBeenCalledWith('/ticketing/admin/sessions/7/status', { status: 'CANCELLED' });
    fireEvent.click(screen.getByRole('button', { name: 'Да, отменить сеанс' }));

    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/sessions/7/status', { status: 'CANCELLED' }));
});
