import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import s from './TicketingEventsPage.module.scss';
import { postSeatBlock, type SessionDetail } from './ticketingEventsApi';

// Ручная блокировка мест сеанса: менеджер отмечает места на схеме, указывает причину и снимает
// свободные с продажи либо возвращает заблокированные. Проданные и удерживаемые не меняются.

const MIN_REASON_LENGTH = 3;

export interface SeatSelection {
    isOn: boolean;
    selected: ReadonlySet<number>;
    toggle: (seatId: number) => void;
    setIsOn: (isOn: boolean) => void;
    clear: () => void;
}

// Выбор мест на схеме; сбрасывается при выходе из режима и при смене сеанса.
export const useSeatSelection = (sessionId: number): SeatSelection => {
    const [isOn, setIsOn] = useState(false);
    const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
    const clear = useCallback(() => setSelected(new Set()), []);
    const toggle = useCallback((seatId: number) => setSelected((current) => {
        const next = new Set(current);
        if (!next.delete(seatId)) next.add(seatId);
        return next;
    }), []);

    useEffect(() => {
        setIsOn(false);
        clear();
    }, [sessionId, clear]);
    useEffect(() => {
        if (!isOn) clear();
    }, [isOn, clear]);

    return { isOn, selected, toggle, setIsOn, clear };
};

export interface SelectedSeats {
    free: number[];
    blocked: number[];
    // Проданные и удерживаемые: выбрать на схеме можно, изменить нельзя.
    taken: number;
    reasons: string[];
}

export const splitSelection = (seats: SessionDetail['seats'], selected: ReadonlySet<number>): SelectedSeats => {
    const chosen = seats.filter((seat) => selected.has(seat.seatId));
    const blocked = chosen.filter((seat) => seat.status === 'BLOCKED');
    const free = chosen.filter((seat) => seat.status === 'AVAILABLE');
    return {
        free: free.map((seat) => seat.seatId),
        blocked: blocked.map((seat) => seat.seatId),
        taken: chosen.length - free.length - blocked.length,
        reasons: Array.from(new Set(blocked.flatMap((seat) => (seat.blockReason ? [seat.blockReason] : [])))),
    };
};

const SelectionNotes = memo(({ seats }: { seats: SelectedSeats }) => {
    const { t } = useTranslation();

    return (
        <>
            {seats.reasons.length > 0 && (
                <span className={s.muted}>{`${t('Причина блокировки выбранных мест')}: ${seats.reasons.join('; ')}`}</span>
            )}
            {seats.taken > 0 && (
                <span className={s.muted}>{t('Проданные и удерживаемые места не изменятся: {{count}}', { count: seats.taken })}</span>
            )}
        </>
    );
});

interface SeatBlockFormProps {
    session: SessionDetail;
    selection: SeatSelection;
    // Перечитать сеанс: схема показывает новое состояние мест.
    onChanged: (sessionId: number) => void;
}

const useSeatBlockAction = ({ session, selection, onChanged }: SeatBlockFormProps, reason: string) => {
    const [isSaving, setIsSaving] = useState(false);
    const [hasFailed, setHasFailed] = useState(false);
    const { clear } = selection;

    const apply = useCallback(async (seatIds: number[], blocked: boolean) => {
        setIsSaving(true);
        setHasFailed(false);
        try {
            await postSeatBlock(session.id, { seatIds, blocked, reason: reason.trim() });
        } catch {
            setHasFailed(true);
        }
        // И после отказа: место могли купить, пока шёл выбор, — схема должна это показать.
        clear();
        setIsSaving(false);
        onChanged(session.id);
    }, [session.id, reason, clear, onChanged]);

    return { apply, isSaving, hasFailed };
};

const OpenSeatBlockForm = memo((props: SeatBlockFormProps) => {
    const { session, selection } = props;
    const { t } = useTranslation();
    const [reason, setReason] = useState('');
    const { apply, isSaving, hasFailed } = useSeatBlockAction(props, reason);
    const seats = useMemo(() => splitSelection(session.seats, selection.selected), [session.seats, selection.selected]);
    const isBlocked = isSaving || reason.trim().length < MIN_REASON_LENGTH;

    return (
        <div className={s.seatBlock} role="group" aria-label={t('Блокировка мест')}>
            <span className={s.muted}>
                {t('Отметьте места на схеме: свободные можно снять с продажи, заблокированные — вернуть в продажу.')}
            </span>
            <SelectionNotes seats={seats} />
            <Input label={t('Причина')} value={reason} onChange={setReason} fullWidth />
            {hasFailed && (
                <span className={s.error} role="alert">
                    {t('Места не изменены: одно из них уже занято или изменилось. Схема обновлена — выберите места заново.')}
                </span>
            )}
            <div className={s.actions}>
                <Button disabled={isBlocked || seats.free.length === 0} onClick={() => apply(seats.free, true)}>
                    {t('Снять с продажи: {{count}}', { count: seats.free.length })}
                </Button>
                <Button disabled={isBlocked || seats.blocked.length === 0} onClick={() => apply(seats.blocked, false)}>
                    {t('Вернуть в продажу: {{count}}', { count: seats.blocked.length })}
                </Button>
                <Button onClick={() => selection.setIsOn(false)}>{t('Закончить')}</Button>
            </div>
        </div>
    );
});

export const SeatBlockForm = memo((props: SeatBlockFormProps) => {
    const { t } = useTranslation();
    if (props.selection.isOn) return <OpenSeatBlockForm {...props} />;

    return (
        <div>
            <Button onClick={() => props.selection.setIsOn(true)}>{t('Блокировка мест')}</Button>
        </div>
    );
});
