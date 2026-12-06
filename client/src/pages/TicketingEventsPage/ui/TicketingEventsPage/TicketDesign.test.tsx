import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { $apiPrivate } from '@/shared/api/api';
import { TicketDesign } from './TicketDesign';

jest.mock('@/shared/api/api', () => ({
    $api: { get: jest.fn() },
    $apiPrivate: { get: jest.fn(), post: jest.fn(), delete: jest.fn() },
    injectStore: jest.fn(),
    csrfActions: { reset: jest.fn() },
}));

const getMock = $apiPrivate.get as jest.Mock;
const postMock = $apiPrivate.post as jest.Mock;
const deleteMock = $apiPrivate.delete as jest.Mock;

const picture = (size = 1024) => {
    const file = new File(['x'], 'art.png', { type: 'image/png' });
    Object.defineProperty(file, 'size', { value: size });
    return file;
};

const choose = (file: File) => fireEvent.change(screen.getByLabelText('Файл картинки билета'), { target: { files: [file] } });

beforeEach(() => {
    getMock.mockReset();
    postMock.mockReset();
    deleteMock.mockReset();
});

test('an event without a picture offers an upload and sends the chosen file', async () => {
    postMock.mockResolvedValueOnce({});
    const onChanged = jest.fn();
    render(<TicketDesign eventId={3} hasImage={false} onChanged={onChanged} />);

    expect(screen.getByText('Билет без картинки')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Убрать картинку' })).not.toBeInTheDocument();
    const file = picture();
    choose(file);

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const [url, body] = postMock.mock.calls[0];
    expect(url).toBe('/ticketing/admin/events/3/ticket-image');
    expect((body as FormData).get('file')).toBe(file);
});

test('the server explains why a picture was refused', async () => {
    postMock.mockRejectedValueOnce({ response: { status: 422, data: { reason: 'NOT_SQUARE' } } });
    const onChanged = jest.fn();
    render(<TicketDesign eventId={3} hasImage={false} onChanged={onChanged} />);
    choose(picture());

    expect(await screen.findByRole('alert')).toHaveTextContent('Картинка должна быть квадратной.');
    expect(onChanged).not.toHaveBeenCalled();
});

test('a file over five megabytes is not sent at all', () => {
    render(<TicketDesign eventId={3} hasImage={false} onChanged={jest.fn()} />);
    choose(picture(6 * 1024 * 1024));

    expect(screen.getByRole('alert')).toHaveTextContent('Файл больше 5 МБ.');
    expect(postMock).not.toHaveBeenCalled();
});

test('a picture is replaced or removed after a second click', async () => {
    deleteMock.mockResolvedValueOnce({});
    const onChanged = jest.fn();
    render(<TicketDesign eventId={3} hasImage onChanged={onChanged} />);

    expect(screen.getByText('Билет с картинкой')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Заменить картинку' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Убрать картинку' }));
    expect(deleteMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Да, убрать' }));

    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('/ticketing/admin/events/3/ticket-image'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
});

test('the sample ticket opens in a new tab, and a failure is reported', async () => {
    const tab = { location: { href: '' }, close: jest.fn() };
    const originalOpen = window.open;
    // Вместо настоящей вкладки — объект с тем, что от неё нужно: адрес и закрытие.
    Object.defineProperty(window, 'open', { value: jest.fn(() => tab), configurable: true, writable: true });
    Object.assign(URL, { createObjectURL: jest.fn(() => 'blob:ticket') });
    getMock.mockResolvedValueOnce({ data: new Blob(['pdf']) }).mockRejectedValueOnce(new Error('offline'));
    render(<TicketDesign eventId={3} hasImage={false} onChanged={jest.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Посмотреть билет' }));
    await waitFor(() => expect(tab.location.href).toBe('blob:ticket'));
    expect(getMock).toHaveBeenCalledWith('/ticketing/admin/events/3/ticket-preview.pdf', { responseType: 'blob' });

    fireEvent.click(screen.getByRole('button', { name: 'Посмотреть билет' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось открыть образец билета.');
    expect(tab.close).toHaveBeenCalled();
    Object.defineProperty(window, 'open', { value: originalOpen, configurable: true, writable: true });
});
