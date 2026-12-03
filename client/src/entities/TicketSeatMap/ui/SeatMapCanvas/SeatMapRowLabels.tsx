import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { SeatPosition } from '../../model/types/seatMap';
import cls from './SeatMapCanvas.module.scss';
import { SeatMapLabel } from './SeatMapLabel';

interface SeatRow {
    label: string;
    y: number;
    seatIds: number[];
}

const groupRows = (seats: SeatPosition[]) => {
    const rows = new Map<string, SeatRow>();
    seats.forEach(({ id, rowLabel, y }) => {
        const key = JSON.stringify([rowLabel, y]);
        const row = rows.get(key) ?? { label: rowLabel, y, seatIds: [] };
        row.seatIds.push(id);
        rows.set(key, row);
    });
    return [...rows.values()];
};

const ROW_LABEL_WIDTH = 28;

interface RowLabelProps {
    row: SeatRow;
    seatSize: number;
    selected?: boolean;
    onToggle?: (seatIds: number[]) => void;
}

const SeatMapRowLabel = memo(({ row, seatSize, selected, onToggle }: RowLabelProps) => {
    const { t } = useTranslation();
    const label = (
        <SeatMapLabel className={cls.rowNumber} label={row.label} x={ROW_LABEL_WIDTH / 2} y={row.y + seatSize / 2} />
    );
    if (!onToggle) return label;

    return (
        <g
            className={cls.rowToggle}
            role="button"
            tabIndex={0}
            aria-label={`${t('Выбрать ряд')} ${row.label}`}
            aria-pressed={selected}
            onClick={() => onToggle(row.seatIds)}
            onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                onToggle(row.seatIds);
            }}
        >
            <rect x={0} y={row.y} width={ROW_LABEL_WIDTH} height={seatSize} rx={6} />
            {label}
        </g>
    );
});

interface SeatMapRowLabelsProps {
    seats: SeatPosition[];
    seatSize: number;
    selectedSeatIds?: ReadonlySet<number>;
    onToggle?: (seatIds: number[]) => void;
}

export const SeatMapRowLabels = memo(({ seats, seatSize, selectedSeatIds, onToggle }: SeatMapRowLabelsProps) => {
    const rows = useMemo(() => groupRows(seats), [seats]);
    return (
        <>
            {rows.map((row) => (
                <SeatMapRowLabel
                    key={row.seatIds[0]}
                    row={row}
                    seatSize={seatSize}
                    selected={row.seatIds.every((id) => selectedSeatIds?.has(id))}
                    onToggle={onToggle}
                />
            ))}
        </>
    );
});
