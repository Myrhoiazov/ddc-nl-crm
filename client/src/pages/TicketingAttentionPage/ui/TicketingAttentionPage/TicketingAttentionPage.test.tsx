import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createReduxStore, ReduxStoreWithManager, StateSchema } from '@/app/providers/StoreProvider';
import { RoleKey } from '@/entities/Role';
import { $apiPrivate } from '@/shared/api/api';
import TicketingAttentionPage from './TicketingAttentionPage';
import type { AttentionList, ReviewOrder, StuckRefund } from './ticketingAttentionApi';

jest.mock('@/shared/api/api', () => ({
    $api: { get: jest.fn() },
    $apiPrivate: { get: jest.fn(), post: jest.fn() },
    injectStore: jest.fn(),
    csrfActions: { reset: jest.fn() },
}));

const getMock = $apiPrivate.get as jest.Mock;
const postMock = $apiPrivate.post as jest.Mock;

const session = { id: 7, startsAt: '2027-03-01T19:00:00.000Z', event: { title: 'Весенний концерт' } };

const lateOrder: ReviewOrder = {
    id: 41, number: 'T-7K2M9QXA', buyerName: 'Anna de Vries', buyerEmail: 'anna@example.com', buyerPhone: null,
    totalCents: 7650, currency: 'EUR', reviewReason: 'LATE_PAYMENT',
    createdAt: '2027-02-20T10:00:00.000Z', updatedAt: '2027-02-20T11:30:00.000Z', session,
    payments: [{
        molliePaymentId: 'tr_late12345', status: 'paid', amountCents: 7650, method: 'ideal', paidAt: '2027-02-20T11:30:00.000Z',
        refundedCents: 0, chargedBackCents: 0, mollieMode: 'LIVE',
    }],
    refundable: true, refundStarted: false,
};

const chargeback: ReviewOrder = {
    ...lateOrder, id: 42, number: 'T-CHARGE01', reviewReason: 'CHARGEBACK', refundable: false,
    payments: [{ ...lateOrder.payments[0], molliePaymentId: 'tr_charge123', status: 'charged_back', chargedBackCents: 7650 }],
};

const stuckRefund: StuckRefund = {
    id: 9, status: 'FAILED', amountCents: 2500, currency: 'EUR', reason: 'Гость не придёт', lastError: 'Mollie is unavailable',
    createdAt: '2027-02-21T09:00:00.000Z',
    order: { id: 50, number: 'T-REFUND01', status: 'PAID', buyerName: 'Jan Jansen', buyerEmail: 'jan@example.com', session },
};

const respondWith = (...lists: AttentionList[]) => {
    lists.forEach((list) => getMock.mockResolvedValueOnce({ data: list }));
};

function renderPage() {
    const initialState = {
        user: { _inited: true, authData: { id: '1', username: 'denis', email: 'd@example.com', role: RoleKey.ADMIN } },
    } as StateSchema;
    const store = createReduxStore(initialState) as ReduxStoreWithManager;
    return render(
        <Provider store={store}>
            <MemoryRouter>
                <TicketingAttentionPage />
            </MemoryRouter>
        </Provider>,
    );
}

const typeReason = (card: HTMLElement, value: string) => {
    fireEvent.change(within(card).getByRole('textbox'), { target: { value } });
};

beforeEach(() => {
    getMock.mockReset();
    postMock.mockReset();
});

test('says that nothing waits for a decision when both lists are empty', async () => {
    respondWith({ orders: [], refunds: [] });
    renderPage();

    expect(await screen.findByRole('status')).toHaveTextContent('Всё в порядке');
    expect(getMock).toHaveBeenCalledWith('/ticketing/admin/attention');
});

test('reports a failed load instead of an empty list', async () => {
    getMock.mockRejectedValueOnce(new Error('offline'));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить список.');
});

test('shows a late payment with what Mollie knows and returns the whole amount after a reason and a confirmation', async () => {
    respondWith({ orders: [lateOrder], refunds: [] }, { orders: [], refunds: [] });
    postMock.mockResolvedValueOnce({});
    renderPage();

    const card = (await screen.findByText(/T-7K2M9QXA/)).closest('li') as HTMLElement;
    expect(card).toHaveTextContent('Весенний концерт');
    expect(card).toHaveTextContent('anna@example.com');
    expect(card).toHaveTextContent('места уже заняты');
    expect(card).toHaveTextContent('tr_late12345');

    const refundButton = within(card).getByRole('button', { name: /Вернуть/ });
    expect(refundButton).toBeDisabled();
    typeReason(card, 'Места проданы другому покупателю');
    fireEvent.click(refundButton);
    expect(postMock).not.toHaveBeenCalled();
    fireEvent.click(within(card).getByRole('button', { name: 'Да, вернуть' }));

    await waitFor(() => expect(postMock).toHaveBeenCalledWith(
        '/ticketing/admin/orders/41/refunds', { itemIds: [], reason: 'Места проданы другому покупателю' },
    ));
    expect(await screen.findByRole('status')).toHaveTextContent('Всё в порядке');
});

test('a chargeback is shown without a refund action and points to Mollie', async () => {
    respondWith({ orders: [chargeback], refunds: [] });
    renderPage();

    const card = (await screen.findByText(/T-CHARGE01/)).closest('li') as HTMLElement;
    expect(card).toHaveTextContent('оспорил платёж');
    expect(card).toHaveTextContent('charged_back');
    expect(card).toHaveTextContent('разберите платёж в кабинете Mollie');
    expect(within(card).queryByRole('button')).not.toBeInTheDocument();
});

test('a refund the provider refused says the money was not returned and lists the refund for a retry', async () => {
    respondWith({ orders: [lateOrder], refunds: [] }, { orders: [{ ...lateOrder, refundable: false, refundStarted: true }], refunds: [stuckRefund] });
    postMock.mockRejectedValueOnce({ response: { status: 502 } });
    renderPage();

    const card = (await screen.findByText(/T-7K2M9QXA/)).closest('li') as HTMLElement;
    typeReason(card, 'Места проданы');
    fireEvent.click(within(card).getByRole('button', { name: /Вернуть/ }));
    fireEvent.click(within(card).getByRole('button', { name: 'Да, вернуть' }));

    expect(await screen.findByText(/T-REFUND01/)).toBeInTheDocument();
    expect(screen.getByText(/Возврат уже начат/)).toBeInTheDocument();
});

test('retries a refund that was not confirmed and reloads the list', async () => {
    respondWith({ orders: [], refunds: [stuckRefund] }, { orders: [], refunds: [] });
    postMock.mockResolvedValueOnce({});
    renderPage();

    const card = (await screen.findByText(/T-REFUND01/)).closest('li') as HTMLElement;
    expect(card).toHaveTextContent('Деньги не возвращены');
    expect(card).toHaveTextContent('Mollie is unavailable');
    fireEvent.click(within(card).getByRole('button', { name: 'Повторить возврат' }));

    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/refunds/9/retry'));
    expect(await screen.findByRole('status')).toHaveTextContent('Всё в порядке');
});
