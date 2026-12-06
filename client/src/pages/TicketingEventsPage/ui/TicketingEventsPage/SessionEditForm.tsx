import { FormEvent, memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ButtonTheme } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import s from './TicketingEventsPage.module.scss';
import type { SessionChanges, SessionDetail } from './ticketingEventsApi';
import { isoToLocalInput, localInputToIso } from './ticketingFormat';

interface SessionEditValues {
    startsAt: string;
    doorsAt: string;
    salesStartAt: string;
    salesEndAt: string;
    maxSeatsPerOrder: string;
}

const MIN_SEATS = 1;
const MAX_SEATS = 20;

const toValues = (session: SessionDetail): SessionEditValues => ({
    startsAt: isoToLocalInput(session.startsAt),
    doorsAt: isoToLocalInput(session.doorsAt),
    salesStartAt: isoToLocalInput(session.salesStartAt),
    salesEndAt: isoToLocalInput(session.salesEndAt),
    maxSeatsPerOrder: String(session.maxSeatsPerOrder),
});

// Собирает тело запроса; null — форма заполнена некорректно. Пустая дата означает «не задано».
export const buildSessionChanges = (values: SessionEditValues): SessionChanges | null => {
    const startsAt = localInputToIso(values.startsAt);
    const maxSeatsPerOrder = Number(values.maxSeatsPerOrder);
    const seatsValid = Number.isInteger(maxSeatsPerOrder) && maxSeatsPerOrder >= MIN_SEATS && maxSeatsPerOrder <= MAX_SEATS;
    if (!startsAt || !seatsValid) return null;
    return {
        startsAt,
        doorsAt: localInputToIso(values.doorsAt),
        salesStartAt: localInputToIso(values.salesStartAt),
        salesEndAt: localInputToIso(values.salesEndAt),
        maxSeatsPerOrder,
    };
};

interface DateFieldProps {
    label: string;
    value: string;
    onChange: (value: string) => void;
}

const DateField = memo(({ label, value, onChange }: DateFieldProps) => (
    <label className={s.field}>
        <span className={s.fieldLabel}>{label}</span>
        <input className={s.dateInput} type="datetime-local" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
));

interface SessionEditFormProps {
    session: SessionDetail;
    onSubmit: (changes: SessionChanges) => Promise<boolean>;
    onCancel: () => void;
}

export const SessionEditForm = memo(({ session, onSubmit, onCancel }: SessionEditFormProps) => {
    const { t } = useTranslation();
    const [values, setValues] = useState(() => toValues(session));
    const [isSaving, setIsSaving] = useState(false);
    const changes = buildSessionChanges(values);
    const set = useCallback((field: keyof SessionEditValues) => (value: string) => {
        setValues((current) => ({ ...current, [field]: value }));
    }, []);

    const handleSubmit = useCallback(async (event: FormEvent) => {
        event.preventDefault();
        if (!changes) return;
        setIsSaving(true);
        const saved = await onSubmit(changes);
        setIsSaving(false);
        if (saved) onCancel();
    }, [changes, onSubmit, onCancel]);

    return (
        <form className={s.sessionForm} onSubmit={handleSubmit}>
            <div className={s.formRow}>
                <DateField label={t('Дата и время начала')} value={values.startsAt} onChange={set('startsAt')} />
                <DateField label={t('Открытие дверей')} value={values.doorsAt} onChange={set('doorsAt')} />
            </div>
            <div className={s.formRow}>
                <DateField label={t('Начало продаж')} value={values.salesStartAt} onChange={set('salesStartAt')} />
                <DateField label={t('Окончание продаж')} value={values.salesEndAt} onChange={set('salesEndAt')} />
            </div>
            <Input label={t('Максимум мест в одном заказе')} value={values.maxSeatsPerOrder} onChange={set('maxSeatsPerOrder')} />
            <div className={s.actions}>
                <Button type="submit" theme={ButtonTheme.BACKGROUND} disabled={isSaving || !changes}>{t('Сохранить')}</Button>
                <Button onClick={onCancel}>{t('Отмена')}</Button>
            </div>
        </form>
    );
});
