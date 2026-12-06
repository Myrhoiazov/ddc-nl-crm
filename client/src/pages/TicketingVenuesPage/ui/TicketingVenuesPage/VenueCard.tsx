import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/shared/ui/Button';
import { ConfirmButton } from '@/shared/ui/ConfirmButton';
import { classNames } from '@/shared/lib/classNames/classNames';
import s from './TicketingVenuesPage.module.scss';
import { SeatMapForm } from './SeatMapForm';
import type { NewSeatMap, SeatMapSummary, Venue, VenueChanges } from './ticketingVenuesApi';
import { VenueEditForm } from './VenueEditForm';

interface SeatMapRowProps {
    seatMap: SeatMapSummary;
    isOpen: boolean;
    onOpen: (seatMapId: number) => void;
}

const SeatMapRow = memo(({ seatMap, isOpen, onOpen }: SeatMapRowProps) => {
    const { t } = useTranslation();
    const isPublished = seatMap.status === 'PUBLISHED';

    return (
        <li className={classNames(s.seatMapRow, { [s.seatMapRowActive]: isOpen })}>
            <button type="button" className={s.seatMapLink} onClick={() => onOpen(seatMap.id)}>
                {seatMap.name}
            </button>
            <span className={s.muted}>
                {t('версия {{version}} · мест: {{count}}', { version: seatMap.version, count: seatMap._count.seats })}
            </span>
            <span className={classNames(s.status, { [s.statusPublished]: isPublished })}>
                {isPublished ? t('Опубликована') : t('Черновик')}
            </span>
        </li>
    );
});

interface VenueCardProps {
    venue: Venue;
    openSeatMapId: number | null;
    onOpenSeatMap: (seatMapId: number) => void;
    onCreateSeatMap: (venueId: number, seatMap: NewSeatMap) => Promise<boolean>;
    onEditVenue: (venueId: number, changes: VenueChanges) => Promise<boolean>;
    onDeleteVenue: (venueId: number) => void;
}

type OpenForm = 'none' | 'seatMap' | 'edit';

interface VenueToolbarProps {
    openForm: OpenForm;
    onToggleForm: (form: OpenForm) => void;
    onDelete: () => void;
}

const VenueToolbar = memo(({ openForm, onToggleForm, onDelete }: VenueToolbarProps) => {
    const { t } = useTranslation();
    const toggle = (form: OpenForm) => onToggleForm(openForm === form ? 'none' : form);

    return (
        <div className={s.formActions}>
            <Button onClick={() => toggle('seatMap')}>{openForm === 'seatMap' ? t('Отмена') : t('Новая схема зала')}</Button>
            <Button onClick={() => toggle('edit')}>{t('Изменить площадку')}</Button>
            <ConfirmButton label={t('Удалить площадку')} question={t('Удалить площадку и её схемы?')} onConfirm={onDelete} />
        </div>
    );
});

export const VenueCard = memo((props: VenueCardProps) => {
    const { venue, openSeatMapId, onOpenSeatMap, onCreateSeatMap, onEditVenue, onDeleteVenue } = props;
    const { t } = useTranslation();
    const [openForm, setOpenForm] = useState<OpenForm>('none');
    const closeForm = useCallback(() => setOpenForm('none'), []);

    const handleCreate = useCallback(async (seatMap: NewSeatMap) => {
        const created = await onCreateSeatMap(venue.id, seatMap);
        if (created) closeForm();
        return created;
    }, [onCreateSeatMap, venue.id, closeForm]);
    const handleEdit = useCallback((changes: VenueChanges) => onEditVenue(venue.id, changes), [onEditVenue, venue.id]);
    const handleDelete = useCallback(() => onDeleteVenue(venue.id), [onDeleteVenue, venue.id]);

    return (
        <section className={s.card}>
            <div className={s.previewHeader}>
                <div>
                    <h2 className={s.cardTitle}>{venue.name}</h2>
                    <span className={s.muted}>{[venue.city, venue.address].filter(Boolean).join(', ')}</span>
                </div>
                <VenueToolbar openForm={openForm} onToggleForm={setOpenForm} onDelete={handleDelete} />
            </div>
            {openForm === 'edit' && <VenueEditForm venue={venue} onSubmit={handleEdit} onCancel={closeForm} />}
            {venue.seatMaps.length === 0 && openForm !== 'seatMap' && (
                <span className={s.muted}>{t('Схем зала пока нет.')}</span>
            )}
            <ul className={s.seatMapList}>
                {venue.seatMaps.map((seatMap) => (
                    <SeatMapRow key={seatMap.id} seatMap={seatMap} isOpen={seatMap.id === openSeatMapId} onOpen={onOpenSeatMap} />
                ))}
            </ul>
            {openForm === 'seatMap' && <SeatMapForm onSubmit={handleCreate} />}
        </section>
    );
});
