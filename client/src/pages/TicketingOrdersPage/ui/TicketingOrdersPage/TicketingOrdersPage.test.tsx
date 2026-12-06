import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createReduxStore, ReduxStoreWithManager, StateSchema } from '@/app/providers/StoreProvider';
import { RoleKey } from '@/entities/Role';
import { $apiPrivate } from '@/shared/api/api';
import TicketingOrdersPage from './TicketingOrdersPage';
import type { FoundOrder, OrderDetails } from './ticketingOrdersApi';

jest.mock('@/shared/api/api', () => ({
    $api: { get: jest.fn() },
    $apiPrivate: { get: jest.fn(), post: jest.fn() },
    injectStore: jest.fn(),
    csrfActions: { reset: jest.fn() },
}));

const getMock = $apiPrivate.get as jest.Mock;
const postMock = $apiPrivate.post as jest.Mock;

const order: FoundOrder = {
    id: 41, number: 'T-7K2M9QXA', status: 'PAID', buyerName: 'Anna de Vries', buyerEmail: 'anna@example.com', buyerPhone: null,
    totalCents: 5150, refundedCents: 0, currency: 'EUR', createdAt: '2027-02-20T10:00:00.000Z', paidAt: '2027-02-20T10:05:00.000Z',
    items: [
        { id: 1, status: 'ACTIVE', sectionLabel: 'Балкон', rowLabel: '2', seatLabel: '9', categoryName: 'VIP', priceCents: 2500, ticket: { shortCode: '1A0795DE', status: 'USED' } },
        { id: 2, status: 'ACTIVE', sectionLabel: 'Балкон', rowLabel: '2', seatLabel: '10', categoryName: 'VIP', priceCents: 2500, ticket: { shortCode: '2B0795DE', status: 'VALID' } },
    ],
    refunds: [],
    session: { id: 7, startsAt: '2027-03-01T19:00:00.000Z', event: { title: 'Весенний концерт' } },
};

const details: OrderDetails = {
    order: {
        ...order, subtotalCents: 5000, feeCents: 150, locale: 'nl', reviewReason: null,
        payments: [{ molliePaymentId: 'tr_abc12345', status: 'paid', method: 'ideal', amountCents: 5150, mollieMode: 'LIVE', createdAt: '2027-02-20T10:01:00.000Z' }],
    },
    history: [
        { at: '2027-02-20T10:00:00.000Z', kind: 'ORDER_CREATED' },
        { at: '2027-02-20T10:01:00.000Z', kind: 'PAYMENT_STARTED', paymentId: 'tr_abc12345' },
        { at: '2027-02-20T10:05:00.000Z', kind: 'PAID' },
        { at: '2027-02-20T10:06:00.000Z', kind: 'EMAIL_SENT', emailType: 'TICKETS' },
        { at: '2027-02-21T09:00:00.000Z', kind: 'EMAIL_FAILED', emailType: 'RESEND', error: 'Mailbox full' },
        { at: '2027-02-22T09:00:00.000Z', kind: 'REFUND_FAILED', amountCents: 2500, reason: 'Гость не придёт' },
        { at: '2027-03-01T18:40:00.000Z', kind: 'CHECKED_IN', ticketCode: '1A0795DE' },
    ],
};

function renderPage(route = '/ticketing/orders') {
    const initialState = {
        user: { _inited: true, authData: { id: '1', username: 'denis', email: 'd@example.com', role: RoleKey.ADMIN } },
    } as StateSchema;
    const store = createReduxStore(initialState) as ReduxStoreWithManager;
    return render(
        <Provider store={store}>
            <MemoryRouter initialEntries={[route]}>
                <TicketingOrdersPage />
            </MemoryRouter>
        </Provider>,
    );
}

const searchFor = (value: string) => {
    fireEvent.change(screen.getByRole('textbox'), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Найти' }));
};

beforeEach(() => {
    getMock.mockReset();
    postMock.mockReset();
});

test('asks for at least three characters and does not search before that', () => {
    renderPage();

    expect(screen.getByText('Введите не меньше трёх символов.')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: ' an ' } });
    expect(screen.getByRole('button', { name: 'Найти' })).toBeDisabled();
    expect(getMock).not.toHaveBeenCalled();
});

test('finds an order and shows its buyer, session, seats and tickets', async () => {
    getMock.mockResolvedValueOnce({ data: { items: [order] } });
    renderPage();
    searchFor('  anna@example ');

    const card = (await screen.findByText('Anna de Vries')).closest('li') as HTMLElement;
    expect(getMock).toHaveBeenCalledWith('/ticketing/admin/orders', { params: { q: 'anna@example' } });
    expect(card).toHaveTextContent('T-7K2M9QXA');
    expect(card).toHaveTextContent('Весенний концерт');
    expect(card).toHaveTextContent('Балкон, ряд 2, место 9');
    expect(card).toHaveTextContent('1A0795DE · использован');
    expect(within(card).getByRole('button', { name: 'Оформить возврат' })).toBeInTheDocument();
});

test('searches straight away when the address carries a query, as a link from another page does', async () => {
    getMock.mockResolvedValueOnce({ data: { items: [order] } });
    renderPage('/ticketing/orders?q=T-7K2M9QXA');

    expect(await screen.findByText('Anna de Vries')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue('T-7K2M9QXA');
});

test('says so when nothing is found or the search fails', async () => {
    getMock.mockResolvedValueOnce({ data: { items: [] } });
    renderPage();
    searchFor('nobody');
    expect(await screen.findByRole('status')).toHaveTextContent('Заказы не найдены.');

    getMock.mockRejectedValueOnce(new Error('offline'));
    searchFor('somebody');
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось выполнить поиск.');
});

test('opens the history of an order with its money and events in plain words', async () => {
    getMock.mockResolvedValueOnce({ data: { items: [order] } }).mockResolvedValueOnce({ data: details });
    renderPage('/ticketing/orders?q=anna');

    fireEvent.click(await screen.findByRole('button', { name: 'История заказа' }));

    const timeline = await screen.findByRole('list', { name: 'История заказа' });
    expect(getMock).toHaveBeenLastCalledWith('/ticketing/admin/orders/41');
    const rows = within(timeline).getAllByRole('listitem').map((row) => row.textContent);
    expect(rows).toHaveLength(7);
    expect(rows[1]).toContain('Создан платёж tr_abc12345');
    expect(rows[3]).toContain('Отправлено: письмо с билетами');
    expect(rows[4]).toContain('Не доставлено: повторное письмо с билетами — Mailbox full');
    expect(rows[5]).toContain('Возврат не подтверждён, деньги не возвращены');
    expect(rows[5]).toContain('Гость не придёт');
    expect(rows[6]).toContain('Проход по билету 1A0795DE');
    expect(screen.getByText('tr_abc12345 · paid · ideal')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Скрыть историю' }));
    expect(screen.queryByRole('list', { name: 'История заказа' })).not.toBeInTheDocument();
});

test('repeats the search after a refund so the card shows what changed', async () => {
    const refunded: FoundOrder = { ...order, status: 'REFUNDED', refundedCents: 5150 };
    getMock.mockResolvedValueOnce({ data: { items: [order] } }).mockResolvedValueOnce({ data: { items: [refunded] } });
    postMock.mockResolvedValueOnce({});
    renderPage('/ticketing/orders?q=anna');

    fireEvent.click(await screen.findByRole('button', { name: 'Оформить возврат' }));
    const form = screen.getByRole('group', { name: 'Возврат по заказу' });
    fireEvent.change(within(form).getByRole('textbox'), { target: { value: 'Сеанс отменён' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Вернуть деньги' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Да, вернуть' }));

    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/orders/41/refunds', { itemIds: [2], reason: 'Сеанс отменён' }));
    await waitFor(() => expect(getMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Возврат')).toBeInTheDocument();
});
