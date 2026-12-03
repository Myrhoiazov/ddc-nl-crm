import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createReduxStore, ReduxStoreWithManager, StateSchema } from '@/app/providers/StoreProvider';
import { RoleKey } from '@/entities/Role';
import { $apiPrivate } from '@/shared/api/api';
import TicketingVenuesPage from './TicketingVenuesPage';
import type { SeatMapDetail, Venue } from './ticketingVenuesApi';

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

const venue: Venue = {
    id: 5,
    name: 'Театр',
    address: 'Hoofdstraat 1',
    city: 'Amsterdam',
    isActive: true,
    seatMaps: [{ id: 9, version: 1, status: 'DRAFT', name: 'Большой зал', publishedAt: null, _count: { seats: 2 } }],
};

const seatMap: SeatMapDetail = {
    id: 9,
    venueId: 5,
    version: 1,
    status: 'DRAFT',
    name: 'Большой зал',
    canvas: { width: 160, height: 120, seatSize: 28 },
    publishedAt: null,
    categories: [{ id: 1, code: 'C1', name: 'VIP', colorSlot: 1 }],
    seats: [
        { id: 1, categoryId: 1, rowLabel: '1', seatLabel: '1', x: 40, y: 40 },
        { id: 2, categoryId: 1, rowLabel: '1', seatLabel: '2', x: 80, y: 40 },
    ],
};

function renderPage() {
    const initialState = {
        user: { _inited: true, authData: { id: '1', username: 'denis', email: 'd@example.com', role: RoleKey.ADMIN } },
    } as StateSchema;
    const store = createReduxStore(initialState) as ReduxStoreWithManager;
    return render(
        <Provider store={store}>
            <MemoryRouter>
                <TicketingVenuesPage />
            </MemoryRouter>
        </Provider>,
    );
}

beforeEach(() => {
    jest.clearAllMocks();
    getMock.mockImplementation((url: string) => Promise.resolve({
        data: url.endsWith('/venues') ? { items: [venue] } : seatMap,
    }));
    postMock.mockResolvedValue({ data: { ...seatMap, status: 'PUBLISHED' } });
    patchMock.mockResolvedValue({ data: { ...seatMap, name: 'Малый зал' } });
    deleteMock.mockResolvedValue({ data: null });
});

const openSeatMapPreview = async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Театр' });
    fireEvent.click(screen.getByRole('button', { name: 'Большой зал' }));
    await screen.findByRole('group', { name: 'Схема зала' });
};

test('lists venues with their seat maps', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Театр' })).toBeInTheDocument();
    expect(screen.getByText('Amsterdam, Hoofdstraat 1')).toBeInTheDocument();
    expect(screen.getByText('Черновик')).toBeInTheDocument();
    expect(getMock).toHaveBeenCalledWith('/ticketing/admin/venues');
});

test('opens a seat map preview and publishes the draft', async () => {
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Большой зал' }));
    expect(await screen.findByRole('group', { name: 'Схема зала' })).toBeInTheDocument();
    expect(getMock).toHaveBeenCalledWith('/ticketing/admin/seat-maps/9');

    fireEvent.click(screen.getByRole('button', { name: 'Опубликовать схему' }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/seat-maps/9/publish'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Опубликовать схему' })).not.toBeInTheDocument());
});

test('blocks a complete numbered row from the draft preview', async () => {
    postMock.mockResolvedValue({ data: seatMap });
    await openSeatMapPreview();

    fireEvent.click(screen.getByRole('button', { name: 'Выбрать ряд 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Заблокировать' }));

    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/seat-maps/9/seats', {
        seatIds: [1, 2],
        isDefaultBlocked: true,
    }));
});

test('shows the stage below the numbered seats for a bottom-stage map', async () => {
    const bottomMap = { ...seatMap, canvas: { ...seatMap.canvas, stageEdge: 'BOTTOM' } };
    getMock.mockImplementation((url: string) => Promise.resolve({ data: url.endsWith('/venues') ? { items: [venue] } : bottomMap }));

    await openSeatMapPreview();

    const diagram = screen.getByRole('group', { name: 'Схема зала' });
    expect(screen.getByText('2', { selector: 'text' })).toBeInTheDocument();
    expect(diagram.compareDocumentPosition(screen.getByText('Сцена'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

test('fits long labels inside the map while keeping their complete names available', async () => {
    const longLabels = {
        ...seatMap,
        seats: [{ ...seatMap.seats[0], rowLabel: 'Верхний балкон', seatLabel: 'Левый сектор 12' }],
    };
    getMock.mockImplementation((url: string) => Promise.resolve({ data: url.endsWith('/venues') ? { items: [venue] } : longLabels }));

    await openSeatMapPreview();

    expect(screen.getByRole('button', { name: 'Выбрать ряд Верхний балкон' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'VIP · Верхний балкон-Левый сектор 12' })).toBeInTheDocument();
    expect(screen.getByText('Вер…', { selector: 'text' })).toBeInTheDocument();
    expect(screen.getByText('Лев…', { selector: 'text' })).toBeInTheDocument();
});

test('blocks the seats selected on a draft seat map', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Большой зал' }));

    const blockButton = await screen.findByRole('button', { name: 'Заблокировать' });
    expect(blockButton).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'VIP · 1-2' }));
    expect(screen.getByRole('checkbox', { name: 'VIP · 1-2' })).toBeChecked();
    // Тестовый i18n не подставляет параметры — проверяется сам переход подсказки в счётчик.
    expect(screen.getByRole('status')).toHaveTextContent(/^Выбрано мест/);

    postMock.mockResolvedValue({ data: { ...seatMap, seats: [seatMap.seats[0], { ...seatMap.seats[1], isDefaultBlocked: true }] } });
    fireEvent.click(blockButton);

    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/seat-maps/9/seats', {
        seatIds: [2],
        isDefaultBlocked: true,
    }));
    expect(await screen.findByRole('checkbox', { name: 'VIP · 1-2 · заблокировано' })).not.toBeChecked();
    expect(screen.getByText(/закрыто для продажи/)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/^Нажмите на места/);
});

test('moves the selected seats to another category', async () => {
    const twoCategories = { ...seatMap, categories: [...seatMap.categories, { id: 2, code: 'C2', name: 'Балкон', colorSlot: 2 }] };
    getMock.mockImplementation((url: string) => Promise.resolve({ data: url.endsWith('/venues') ? { items: [venue] } : twoCategories }));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Большой зал' }));

    fireEvent.click(await screen.findByRole('checkbox', { name: 'VIP · 1-1' }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '2' } });

    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/seat-maps/9/seats', { seatIds: [1], categoryId: 2 }));
});

test('a published seat map is read-only and can be cloned into a new version', async () => {
    getMock.mockImplementation((url: string) => Promise.resolve({
        data: url.endsWith('/venues') ? { items: [venue] } : { ...seatMap, status: 'PUBLISHED' },
    }));
    postMock.mockResolvedValue({ data: { ...seatMap, id: 10, version: 2 } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Большой зал' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Создать новую версию' }));
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/seat-maps/9/clone'));
    expect(await screen.findByRole('button', { name: 'Опубликовать схему' })).toBeInTheDocument();
});

test('creates a venue from the form', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Театр' });

    const addButton = screen.getByRole('button', { name: 'Добавить площадку' });
    expect(addButton).toBeDisabled();
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Новый зал' } });
    fireEvent.click(addButton);

    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/ticketing/admin/venues', {
        name: 'Новый зал',
        city: undefined,
        address: undefined,
    }));
});

test('shows an error state when venues cannot be loaded', async () => {
    getMock.mockRejectedValue(new Error('network'));
    renderPage();

    expect(await screen.findByText('Не удалось загрузить площадки')).toBeInTheDocument();
});

test('a venue is edited with its current values prefilled', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Театр' });

    fireEvent.click(screen.getByRole('button', { name: 'Изменить площадку' }));
    expect(screen.getByLabelText('Город площадки')).toHaveValue('Amsterdam');
    fireEvent.change(screen.getByLabelText('Название площадки'), { target: { value: ' Новый театр ' } });
    fireEvent.change(screen.getByLabelText('Адрес площадки'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(patchMock).toHaveBeenCalledWith('/ticketing/admin/venues/5', { name: 'Новый театр', city: 'Amsterdam', address: '' }));
});

test('deleting a venue needs a second, explicit click', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Театр' });

    fireEvent.click(screen.getByRole('button', { name: 'Удалить площадку' }));
    expect(deleteMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));

    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('/ticketing/admin/venues/5'));
});

test('a seat map is renamed from its preview', async () => {
    await openSeatMapPreview();

    fireEvent.click(screen.getByRole('button', { name: 'Переименовать схему' }));
    fireEvent.change(screen.getByLabelText('Название схемы'), { target: { value: ' Малый зал ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить название' }));

    await waitFor(() => expect(patchMock).toHaveBeenCalledWith('/ticketing/admin/seat-maps/9', { name: 'Малый зал' }));
    expect(await screen.findByRole('heading', { name: 'Малый зал' })).toBeInTheDocument();
});

test('deleting a seat map closes its preview', async () => {
    await openSeatMapPreview();

    fireEvent.click(screen.getByRole('button', { name: 'Удалить схему' }));
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));

    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('/ticketing/admin/seat-maps/9'));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Схема зала' })).not.toBeInTheDocument());
});

test('a seat map that sessions use cannot be deleted and the reason is shown', async () => {
    deleteMock.mockImplementation(() => Promise.reject(Object.assign(new Error('rejected'), { response: { data: { reason: 'IN_USE' } } })));
    await openSeatMapPreview();

    fireEvent.click(screen.getByRole('button', { name: 'Удалить схему' }));
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('По этой схеме уже созданы сеансы');
    expect(screen.getByRole('group', { name: 'Схема зала' })).toBeInTheDocument();
});
