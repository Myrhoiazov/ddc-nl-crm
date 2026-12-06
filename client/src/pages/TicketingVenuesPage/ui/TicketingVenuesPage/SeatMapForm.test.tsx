import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SeatMapForm } from './SeatMapForm';

test('creates a scheme with custom numbering, gaps and the stage below', async () => {
    const onSubmit = jest.fn().mockResolvedValue(true);
    render(<SeatMapForm onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText('Название схемы'), { target: { value: 'OBA' } });
    fireEvent.click(screen.getByRole('button', { name: 'По рядам' }));
    fireEvent.change(screen.getByLabelText('Категория'), { target: { value: 'Партер' } });
    fireEvent.change(screen.getByLabelText('Номер ряда'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Места слева направо'), { target: { value: '-, 4, 6, -, 5, 3, -' } });
    fireEvent.change(screen.getByLabelText('Положение сцены'), { target: { value: 'BOTTOM' } });
    fireEvent.click(screen.getByRole('button', { name: 'Создать схему' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({
        name: 'OBA',
        categories: ['Партер'],
        rows: [{ label: '0', categoryIndex: 0, slots: [null, '4', '6', null, '5', '3', null] }],
        stageEdge: 'BOTTOM',
    }));
});

test('keeps the existing block generator and includes the chosen stage', async () => {
    const onSubmit = jest.fn().mockResolvedValue(true);
    render(<SeatMapForm onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText('Название схемы'), { target: { value: 'Зал' } });
    fireEvent.change(screen.getByLabelText('Категория'), { target: { value: 'Партер' } });
    fireEvent.change(screen.getByLabelText('Положение сцены'), { target: { value: 'TOP' } });
    fireEvent.click(screen.getByRole('button', { name: 'Создать схему' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({
        name: 'Зал',
        blocks: [{ categoryName: 'Партер', rows: 1, seatsPerRow: 10 }],
        stageEdge: 'TOP',
    }));
});

test('explains why duplicate seat numbers prevent creating a manual scheme', () => {
    const onSubmit = jest.fn().mockResolvedValue(true);
    render(<SeatMapForm onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText('Название схемы'), { target: { value: 'Зал' } });
    fireEvent.click(screen.getByRole('button', { name: 'По рядам' }));
    fireEvent.change(screen.getByLabelText('Категория'), { target: { value: 'Партер' } });
    fireEvent.change(screen.getByLabelText('Номер ряда'), { target: { value: 'А' } });
    fireEvent.change(screen.getByLabelText('Места слева направо'), { target: { value: 'À, -, a' } });

    expect(screen.getByText('В ряду нужны уникальные номера мест длиной до 16 символов.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Создать схему' })).toBeDisabled();
});

test('requires a row in each category before creating a manual scheme', () => {
    const onSubmit = jest.fn().mockResolvedValue(true);
    render(<SeatMapForm onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText('Название схемы'), { target: { value: 'Зал' } });
    fireEvent.click(screen.getByRole('button', { name: 'По рядам' }));
    fireEvent.click(screen.getByRole('button', { name: 'Добавить категорию' }));
    const [first, second] = screen.getAllByLabelText('Категория');
    fireEvent.change(first, { target: { value: 'Партер' } });
    fireEvent.change(second, { target: { value: 'Балкон' } });
    fireEvent.change(screen.getByLabelText('Номер ряда'), { target: { value: 'А' } });
    fireEvent.change(screen.getByLabelText('Места слева направо'), { target: { value: '1, 2' } });

    expect(screen.getByText('Добавьте хотя бы один ряд в каждую категорию.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Создать схему' })).toBeDisabled();
});
