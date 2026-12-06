import { FormEvent, memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ButtonTheme } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import s from './TicketingEventsPage.module.scss';
import type { EventChanges, TicketEvent } from './ticketingEventsApi';

interface EventEditFormProps {
    event: TicketEvent;
    onSubmit: (changes: EventChanges) => Promise<boolean>;
    onCancel: () => void;
}

interface FieldProps {
    value: string;
    onChange: (value: string) => void;
}

// Пустая ссылка допустима: тогда покупатель видит общую политику возвратов из настроек витрины.
export const isRefundPolicyLinkValid = (value: string): boolean => {
    const link = value.trim();
    if (!link) return true;
    try {
        const url = new URL(link);
        return url.protocol === 'https:' && !url.username && !url.password;
    } catch {
        return false;
    }
};

const DescriptionField = memo(({ value, onChange }: FieldProps) => {
    const { t } = useTranslation();
    // Общий Textarea не связывает подпись с полем; здесь подпись должна читаться диктором.
    return (
        <label className={s.field}>
            <span className={s.fieldLabel}>{t('Описание для покупателей')}</span>
            <textarea className={s.textarea} rows={4} maxLength={5000} value={value} onChange={(changeEvent) => onChange(changeEvent.target.value)} />
        </label>
    );
});

const RefundPolicyField = memo(({ value, onChange }: FieldProps) => {
    const { t } = useTranslation();
    const isValid = isRefundPolicyLinkValid(value);
    return (
        <div className={s.field}>
            <Input label={t('Ссылка на политику возвратов')} value={value} onChange={onChange} placeholder="https://" maxLength={500} fullWidth />
            <span className={isValid ? s.muted : s.error} role={isValid ? undefined : 'alert'}>
                {isValid
                    ? t('Покупатель увидит её при оформлении заказа. Пусто — действует общая политика.')
                    : t('Нужна ссылка, которая начинается с https://')}
            </span>
        </div>
    );
});

export const EventEditForm = memo(({ event, onSubmit, onCancel }: EventEditFormProps) => {
    const { t } = useTranslation();
    const [title, setTitle] = useState(event.title);
    const [description, setDescription] = useState(event.description ?? '');
    const [refundPolicyUrl, setRefundPolicyUrl] = useState(event.refundPolicyUrl ?? '');
    const [isSaving, setIsSaving] = useState(false);

    const handleSubmit = useCallback(async (submitEvent: FormEvent) => {
        submitEvent.preventDefault();
        setIsSaving(true);
        const saved = await onSubmit({ title: title.trim(), description: description.trim(), refundPolicyUrl: refundPolicyUrl.trim() });
        setIsSaving(false);
        if (saved) onCancel();
    }, [onSubmit, onCancel, title, description, refundPolicyUrl]);

    const canSave = !isSaving && Boolean(title.trim()) && isRefundPolicyLinkValid(refundPolicyUrl);
    return (
        <form className={s.sessionForm} onSubmit={handleSubmit}>
            <Input label={t('Название события')} value={title} onChange={setTitle} fullWidth />
            <DescriptionField value={description} onChange={setDescription} />
            <RefundPolicyField value={refundPolicyUrl} onChange={setRefundPolicyUrl} />
            <div className={s.actions}>
                <Button type="submit" theme={ButtonTheme.BACKGROUND} disabled={!canSave}>{t('Сохранить')}</Button>
                <Button onClick={onCancel}>{t('Отмена')}</Button>
            </div>
        </form>
    );
});
