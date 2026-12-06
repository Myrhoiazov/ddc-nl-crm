import { FormEvent, memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ButtonTheme } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import s from './TicketingVenuesPage.module.scss';
import type { Venue, VenueChanges } from './ticketingVenuesApi';

interface VenueEditFormProps {
    venue: Venue;
    onSubmit: (changes: VenueChanges) => Promise<boolean>;
    onCancel: () => void;
}

export const VenueEditForm = memo(({ venue, onSubmit, onCancel }: VenueEditFormProps) => {
    const { t } = useTranslation();
    const [name, setName] = useState(venue.name);
    const [city, setCity] = useState(venue.city ?? '');
    const [address, setAddress] = useState(venue.address ?? '');
    const [isSaving, setIsSaving] = useState(false);

    const handleSubmit = useCallback(async (event: FormEvent) => {
        event.preventDefault();
        setIsSaving(true);
        const saved = await onSubmit({ name: name.trim(), city: city.trim(), address: address.trim() });
        setIsSaving(false);
        if (saved) onCancel();
    }, [onSubmit, onCancel, name, city, address]);

    return (
        <form className={s.seatMapForm} onSubmit={handleSubmit}>
            <div className={s.formRow}>
                <Input label={t('Название площадки')} value={name} onChange={setName} fullWidth />
                <Input label={t('Город площадки')} value={city} onChange={setCity} fullWidth />
                <Input label={t('Адрес площадки')} value={address} onChange={setAddress} fullWidth />
            </div>
            <div className={s.formActions}>
                <Button type="submit" theme={ButtonTheme.BACKGROUND} disabled={isSaving || !name.trim()}>{t('Сохранить')}</Button>
                <Button onClick={onCancel}>{t('Отмена')}</Button>
            </div>
        </form>
    );
});
