import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SeatMapCanvas } from '@/entities/TicketSeatMap';
import { Button, ButtonTheme } from '@/shared/ui/Button';
import { ConfirmButton } from '@/shared/ui/ConfirmButton';
import { Input } from '@/shared/ui/Input';
import { classNames } from '@/shared/lib/classNames/classNames';
import s from './TicketingVenuesPage.module.scss';
import { SeatEditToolbar } from './SeatEditToolbar';
import type { SeatChange, SeatMapDetail } from './ticketingVenuesApi';

const toggleSeat = (selected: ReadonlySet<number>, seatId: number): ReadonlySet<number> => {
    const next = new Set(selected);
    if (!next.delete(seatId)) next.add(seatId);
    return next;
};

const toggleRow = (selected: ReadonlySet<number>, seatIds: number[]): ReadonlySet<number> => {
    if (seatIds.every((id) => selected.has(id))) {
        const row = new Set(seatIds);
        return new Set([...selected].filter((id) => !row.has(id)));
    }
    return new Set([...selected, ...seatIds]);
};

const SeatMapHeader = memo(({ seatMap }: { seatMap: SeatMapDetail }) => {
    const { t } = useTranslation();
    const isDraft = seatMap.status === 'DRAFT';
    const blocked = seatMap.seats.filter((seat) => seat.isDefaultBlocked).length;

    return (
        <div className={s.previewHeader}>
            <div>
                <h2 className={s.cardTitle}>{seatMap.name}</h2>
                <span className={s.muted}>
                    {t('версия {{version}} · мест: {{count}}', { version: seatMap.version, count: seatMap.seats.length })}
                    {blocked > 0 && ` · ${t('закрыто для продажи: {{blocked}}', { blocked })}`}
                </span>
            </div>
            <span className={classNames(s.status, { [s.statusPublished]: !isDraft })}>
                {isDraft ? t('Черновик') : t('Опубликована')}
            </span>
        </div>
    );
});

interface SeatMapFooterProps {
    seatMap: SeatMapDetail;
    onPublish: (seatMapId: number) => void;
    onClone: (seatMapId: number) => void;
}

const SeatMapFooter = memo(({ seatMap, onPublish, onClone }: SeatMapFooterProps) => {
    const { t } = useTranslation();

    if (seatMap.status !== 'DRAFT') {
        return (
            <div className={s.formActions}>
                <span className={s.muted}>{t('Опубликованную схему изменить нельзя. Новая версия — её копия-черновик.')}</span>
                <Button onClick={() => onClone(seatMap.id)}>{t('Создать новую версию')}</Button>
            </div>
        );
    }
    return (
        <div className={s.formActions}>
            <span className={s.muted}>{t('После публикации схему нельзя изменить — только создать новую версию.')}</span>
            <Button theme={ButtonTheme.BACKGROUND} onClick={() => onPublish(seatMap.id)}>
                {t('Опубликовать схему')}
            </Button>
        </div>
    );
});

interface SeatMapManageProps {
    seatMap: SeatMapDetail;
    onRename: (seatMapId: number, name: string) => Promise<boolean>;
    onDelete: (seatMapId: number) => void;
}

// Название — подпись для персонала, его можно менять и у опубликованной схемы.
const SeatMapManage = memo(({ seatMap, onRename, onDelete }: SeatMapManageProps) => {
    const { t } = useTranslation();
    const [name, setName] = useState<string | null>(null);
    const isRenaming = name !== null;
    const save = useCallback(async () => {
        if (name?.trim() && await onRename(seatMap.id, name.trim())) setName(null);
    }, [name, onRename, seatMap.id]);

    return (
        <div className={s.formActions}>
            {isRenaming && <Input label={t('Название схемы')} value={name} onChange={setName} />}
            {isRenaming && <Button theme={ButtonTheme.BACKGROUND} disabled={!name.trim()} onClick={save}>{t('Сохранить название')}</Button>}
            {isRenaming
                ? <Button onClick={() => setName(null)}>{t('Отмена')}</Button>
                : <Button onClick={() => setName(seatMap.name)}>{t('Переименовать схему')}</Button>}
            <ConfirmButton label={t('Удалить схему')} question={t('Удалить эту схему зала?')} onConfirm={() => onDelete(seatMap.id)} />
        </div>
    );
});

interface SeatMapPreviewProps extends SeatMapFooterProps, Omit<SeatMapManageProps, 'seatMap'> {
    onChangeSeats: (seatMapId: number, seatIds: number[], change: SeatChange) => Promise<boolean>;
}

export const SeatMapPreview = memo((props: SeatMapPreviewProps) => {
    const { seatMap, onPublish, onClone, onChangeSeats, onRename, onDelete } = props;
    const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
    const isDraft = seatMap.status === 'DRAFT';
    const clearSelection = useCallback(() => setSelected(new Set()), []);
    const handleToggle = useCallback((seatId: number) => setSelected((current) => toggleSeat(current, seatId)), []);
    const handleToggleRow = useCallback((seatIds: number[]) => setSelected((current) => toggleRow(current, seatIds)), []);

    const handleApply = useCallback(async (change: SeatChange) => {
        const saved = await onChangeSeats(seatMap.id, Array.from(selected), change);
        if (saved) clearSelection();
    }, [onChangeSeats, seatMap.id, selected, clearSelection]);

    return (
        <section className={s.card}>
            <SeatMapHeader seatMap={seatMap} />
            <SeatMapCanvas
                canvas={seatMap.canvas}
                categories={seatMap.categories}
                seats={seatMap.seats}
                selectedSeatIds={isDraft ? selected : undefined}
                onSeatToggle={isDraft ? handleToggle : undefined}
                onRowToggle={isDraft ? handleToggleRow : undefined}
            />
            {isDraft && (
                <SeatEditToolbar
                    selectedCount={selected.size}
                    categories={seatMap.categories}
                    onApply={handleApply}
                    onClear={clearSelection}
                />
            )}
            <SeatMapFooter seatMap={seatMap} onPublish={onPublish} onClone={onClone} />
            <SeatMapManage seatMap={seatMap} onRename={onRename} onDelete={onDelete} />
        </section>
    );
});
