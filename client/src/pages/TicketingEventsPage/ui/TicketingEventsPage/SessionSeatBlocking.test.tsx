import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { $apiPrivate } from '@/shared/api/api';
import { SeatBlockForm, splitSelection, useSeatSelection } from './SessionSeatBlocking';
import type { SessionDetail } from './ticketingEventsApi';

jest.mock('@/shared/api/api', () => ({
    $api: { get: jest.fn() },
    $apiPrivate: { get: jest.fn(), post: jest.fn() },
    injectStore: jest.fn(),
    csrfActions: { reset: jest.fn() },
}));

const postMock = $apiPrivate.post as jest.Mock;

const seats: SessionDetail['seats'] = [
    { seatId: 1, status: 'AVAILABLE', priceCents: 2500, blockReason: null },
    { seatId: 2, status: 'AVAILABLE', priceCents: 2500, blockReason: null },
    { seatId: 3, status: 'BLOCKED', priceCents: 2500, blockReason: 'Сломано кресло' },
    { seatId: 4, status: 'SOLD', priceCents: 2500, blockReason: null },
    { seatId: 5, status: 'HELD', priceCents: 2500, blockReason: null },
];

const session = { id: 7, seats } as SessionDetail;

// Вместо схемы зала — кнопки, которые отмечают места так же, как клик по схеме.
const Harness = ({ onChanged }: { onChanged: (sessionId: number) => void }) => {
    const selection = useSeatSelection(session.id);
    return (
        <>
            {seats.map((seat) => (
                <button key={seat.seatId} type="button" onClick={() => selection.toggle(seat.seatId)}>{`seat ${seat.seatId}`}</button>
            ))}
            <span data-testid="selected">{Array.from(selection.selected).join(',')}</span>
            <SeatBlockForm session={session} selection={selection} onChanged={onChanged} />
        </>
    );
};

const pick = (...seatIds: number[]) => seatIds.forEach((seatId) => fireEvent.click(screen.getByRole('button', { name: `seat ${seatId}` })));
// В тестовом окружении t() не подставляет {{count}}: кнопки ищутся по тексту без числа,
// а сами числа проверяет тест splitSelection и тело запроса.
const typeReason = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } });

beforeEach(() => {
    postMock.mockReset();
});

test('a selection is split into seats that can be blocked, unblocked and left alone', () => {
    expect(splitSelection(seats, new Set([1, 2, 3, 4, 5]))).toEqual({ free: [1, 2], blocked: [3], taken: 2, reasons: ['Сломано кресло'] });
    expect(splitSelection(seats, new Set())).toEqual({ free: [], blocked: [], taken: 0, reasons: [] });
});

test('free seats are taken off sale with a reason and the session is reloaded', async () => {
    postMock.mockResolvedValueOnce({});
    const onChanged = jest.fn();
    render(<Harness onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Блокировка мест' }));
    pick(1, 2, 4);

    const block = screen.getByRole('button', { name: /Снять с продажи/ });
    expect(block).toBeDisabled();
    expect(screen.getByText(/Проданные и удерживаемые места не изменятся/)).toBeInTheDocument();
    typeReason('Гости организатора');
    fireEvent.click(block);

    await waitFor(() => expect(postMock).toHaveBeenCalledWith(
        '/ticketing/admin/sessions/7/seats/block', { seatIds: [1, 2], blocked: true, reason: 'Гости организатора' },
    ));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(7));
    expect(screen.getByTestId('selected')).toHaveTextContent('');
});

test('a blocked seat shows why it was blocked and goes back on sale', async () => {
    postMock.mockResolvedValueOnce({});
    render(<Harness onChanged={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Блокировка мест' }));
    pick(3);

    expect(screen.getByText('Причина блокировки выбранных мест: Сломано кресло')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Снять с продажи/ })).toBeDisabled();
    typeReason('Кресло починили');
    fireEvent.click(screen.getByRole('button', { name: /Вернуть в продажу/ }));

    await waitFor(() => expect(postMock).toHaveBeenCalledWith(
        '/ticketing/admin/sessions/7/seats/block', { seatIds: [3], blocked: false, reason: 'Кресло починили' },
    ));
});

test('a refusal says nothing changed and still reloads the seat map', async () => {
    postMock.mockRejectedValueOnce({ response: { status: 409, data: { reason: 'SEAT_NOT_FREE' } } });
    const onChanged = jest.fn();
    render(<Harness onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Блокировка мест' }));
    pick(1);
    typeReason('Гости организатора');
    fireEvent.click(screen.getByRole('button', { name: /Снять с продажи/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Места не изменены');
    expect(onChanged).toHaveBeenCalledWith(7);
});

test('leaving the mode forgets the selection', () => {
    render(<Harness onChanged={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Блокировка мест' }));
    pick(1, 3);
    expect(screen.getByTestId('selected')).toHaveTextContent('1,3');

    fireEvent.click(screen.getByRole('button', { name: 'Закончить' }));
    expect(screen.getByTestId('selected')).toHaveTextContent('');
    expect(screen.getByRole('button', { name: 'Блокировка мест' })).toBeInTheDocument();
});
