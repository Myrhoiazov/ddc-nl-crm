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

export const EventEditForm = memo(({ event, onSubmit, onCancel }: EventEditFormProps) => {
    const { t } = useTranslation();
    const [title, setTitle] = useState(event.title);
    const [description, setDescription] = useState(event.description ?? '');
    const [isSaving, setIsSaving] = useState(false);

    const handleSubmit = useCallback(async (submitEvent: FormEvent) => {
        submitEvent.preventDefault();
        setIsSaving(true);
        const saved = await onSubmit({ title: title.trim(), description: description.trim() });
        setIsSaving(false);
        if (saved) onCancel();
    }, [onSubmit, onCancel, title, description]);

    return (
        <form className={s.sessionForm} onSubmit={handleSubmit}>
            <Input label={t('Название события')} value={title} onChange={setTitle} fullWidth />
            {/* Общий Textarea не связывает подпись с полем; здесь подпись должна читаться диктором. */}
            <label className={s.field}>
                <span className={s.fieldLabel}>{t('Описание для покупателей')}</span>
                <textarea
                    className={s.textarea}
                    rows={4}
                    maxLength={5000}
                    value={description}
                    onChange={(changeEvent) => setDescription(changeEvent.target.value)}
                />
            </label>
            <div className={s.actions}>
                <Button type="submit" theme={ButtonTheme.BACKGROUND} disabled={isSaving || !title.trim()}>{t('Сохранить')}</Button>
                <Button onClick={onCancel}>{t('Отмена')}</Button>
            </div>
        </form>
    );
});
