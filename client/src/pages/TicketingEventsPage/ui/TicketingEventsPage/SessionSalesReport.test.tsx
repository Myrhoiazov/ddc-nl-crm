import { Provider } from 'react-redux';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createReduxStore, ReduxStoreWithManager, StateSchema } from '@/app/providers/StoreProvider';
import { RoleKey } from '@/entities/Role';
import { $apiPrivate } from '@/shared/api/api';
import { SessionSalesReport } from './SessionSalesReport';
import { readFileName, type SalesReport } from './salesReportApi';

jest.mock('@/shared/api/api', () => ({
    $api: { get: jest.fn() },
    $apiPrivate: { get: jest.fn(), post: jest.fn() },
    injectStore: jest.fn(),
    csrfActions: { reset: jest.fn() },
}));

const getMock = $apiPrivate.get as jest.Mock;

const report: SalesReport = {
    session: { id: 7, currency: 'EUR' },
    seats: { AVAILABLE: 36, HELD: 2, SOLD: 3, BLOCKED: 1 },
    categories: [
        { name: 'Standard', tickets: 2, revenueCents: 5000, refundedTickets: 1, refundedCents: 2500 },
        { name: 'VIP', tickets: 1, revenueCents: 4500, refundedTickets: 0, refundedCents: 0 },
    ],
    totals: { orders: 2, tickets: 3, refundedTickets: 1, paidCents: 12300, feeCents: 300, refundedCents: 2500, netCents: 9800 },
};

function renderReport(role: RoleKey = RoleKey.ADMIN, refreshKey = '3') {
    const initialState = {
        user: { _inited: true, authData: { id: '1', username: 'denis', email: 'd@example.com', role } },
    } as StateSchema;
    const store = createReduxStore(initialState) as ReduxStoreWithManager;
    return render(
        <Provider store={store}>
            <SessionSalesReport sessionId={7} refreshKey={refreshKey} />
        </Provider>,
    );
}

beforeEach(() => {
    getMock.mockReset();
});

test('the report is not requested until it is opened', () => {
    renderReport();

    expect(screen.getByRole('button', { name: 'Отчёт о продажах' })).toBeInTheDocument();
    expect(getMock).not.toHaveBeenCalled();
});

test('shows seats, revenue per category, refunds and what is left after them', async () => {
    getMock.mockResolvedValueOnce({ data: report });
    renderReport();
    fireEvent.click(screen.getByRole('button', { name: 'Отчёт о продажах' }));

    const table = await screen.findByRole('table');
    expect(getMock).toHaveBeenCalledWith('/ticketing/admin/sessions/7/sales-report');
    const standard = within(table).getByRole('row', { name: /Standard/ });
    expect(standard).toHaveTextContent('Standard2€ 50,001€ 25,00');
    const section = screen.getByRole('region', { name: 'Отчёт о продажах' });
    expect(section).toHaveTextContent('Продано3');
    expect(section).toHaveTextContent('Удерживается2');
    expect(section).toHaveTextContent('Заблокировано1');
    expect(section).toHaveTextContent('€ 123,00 (в том числе сервисный сбор € 3,00)');
    expect(section).toHaveTextContent('Итого после возвратов€ 98,00');
});

test('a session without paid orders says so instead of an empty table', async () => {
    getMock.mockResolvedValueOnce({ data: { ...report, categories: [] } });
    renderReport();
    fireEvent.click(screen.getByRole('button', { name: 'Отчёт о продажах' }));

    expect(await screen.findByText('Оплаченных заказов пока нет.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
});

test('reports a failed load', async () => {
    getMock.mockRejectedValueOnce(new Error('offline'));
    renderReport();
    fireEvent.click(screen.getByRole('button', { name: 'Отчёт о продажах' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить отчёт.');
});

test('only an administrator is offered the buyers file with personal data', async () => {
    const createUrl = jest.fn(() => 'blob:buyers');
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: jest.fn() });
    getMock.mockResolvedValueOnce({ data: new Blob(['csv']), headers: { 'content-disposition': 'attachment; filename="buyers-spring-2027-03-01.csv"' } });
    const { unmount } = renderReport(RoleKey.ADMIN);

    fireEvent.click(screen.getByRole('button', { name: 'Скачать список покупателей (CSV)' }));
    await waitFor(() => expect(createUrl).toHaveBeenCalled());
    expect(getMock).toHaveBeenCalledWith('/ticketing/admin/sessions/7/buyers.csv', { responseType: 'blob' });

    unmount();
    renderReport(RoleKey.MANAGER);
    expect(screen.queryByRole('button', { name: 'Скачать список покупателей (CSV)' })).not.toBeInTheDocument();
});

test('the file name comes from the server and has a safe default', () => {
    expect(readFileName('attachment; filename="buyers-spring-2027-03-01.csv"')).toBe('buyers-spring-2027-03-01.csv');
    expect(readFileName('attachment; filename=buyers.csv')).toBe('buyers.csv');
    expect(readFileName(undefined)).toBe('buyers.csv');
});
