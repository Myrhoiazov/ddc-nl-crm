import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ButtonTheme } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { Select } from '@/shared/ui/Select';
import s from './TicketingVenuesPage.module.scss';
import {
    MAX_MAP_CATEGORIES, MAX_MANUAL_ROWS, MAX_POSITION_LABEL_LENGTH,
    addManualRow, areManualSlotsValid, hasRowPerCategory, haveUniqueRowLabels, parseManualSlots, type ManualLayoutInput,
} from './manualSeatLayout';

interface ManualSeatMapFieldsProps {
    layout: ManualLayoutInput;
    onChange: (layout: ManualLayoutInput) => void;
}

interface CategoryFieldsProps {
    categories: string[];
    canRemoveLast: boolean;
    onChange: (categories: string[]) => void;
}

const CategoryFields = memo(({ categories, canRemoveLast, onChange }: CategoryFieldsProps) => {
    const { t } = useTranslation();

    return (
        <div className={s.layoutFields}>
            {categories.map((category, index) => (
                <Input
                    key={index}
                    label={t('Категория')}
                    value={category}
                    maxLength={60}
                    onChange={(value) => onChange(categories.map((name, i) => (i === index ? value : name)))}
                    fullWidth
                />
            ))}
            <div className={s.layoutActions}>
                <Button disabled={categories.length >= MAX_MAP_CATEGORIES} onClick={() => onChange([...categories, ''])}>
                    {t('Добавить категорию')}
                </Button>
                {canRemoveLast && (
                    <Button onClick={() => onChange(categories.slice(0, -1))}>{t('Убрать последнюю категорию')}</Button>
                )}
            </div>
        </div>
    );
});

interface ManualRowFieldsProps {
    row: ManualLayoutInput['rows'][number];
    categories: string[];
    canRemove: boolean;
    onChange: (row: ManualRowFieldsProps['row']) => void;
    onRemove: () => void;
}

const ManualRowFields = memo(({ row, categories, canRemove, onChange, onRemove }: ManualRowFieldsProps) => {
    const { t } = useTranslation();
    const invalidSlots = Boolean(row.positions.trim()) && !areManualSlotsValid(parseManualSlots(row.positions));

    return (
        <div className={s.manualRow}>
            <Input
                label={t('Номер ряда')}
                value={row.label}
                maxLength={MAX_POSITION_LABEL_LENGTH}
                onChange={(label) => onChange({ ...row, label })}
            />
            <label>
                <Select
                    label={t('Категория ряда')}
                    value={String(row.categoryIndex)}
                    onChange={(index) => onChange({ ...row, categoryIndex: Number(index) })}
                    options={categories.map((name, index) => ({
                        value: String(index),
                        content: name.trim() || t('Категория {{number}}', { number: index + 1 }),
                    }))}
                />
            </label>
            <Input
                label={t('Места слева направо')}
                value={row.positions}
                onChange={(positions) => onChange({ ...row, positions })}
                aria-invalid={invalidSlots}
                fullWidth
            />
            <Button theme={ButtonTheme.OUTLINE_RED} disabled={!canRemove} onClick={onRemove}>{t('Убрать ряд')}</Button>
            {invalidSlots && (
                <p className={s.rowError} role="alert">
                    {t('В ряду нужны уникальные номера мест длиной до 16 символов.')}
                </p>
            )}
        </div>
    );
});

export const ManualSeatMapFields = memo(({ layout, onChange }: ManualSeatMapFieldsProps) => {
    const { t } = useTranslation();
    const { categories, rows } = layout;
    const canRemoveLast = categories.length > 1 && rows.every((row) => row.categoryIndex !== categories.length - 1);

    return (
        <div className={s.layoutFields}>
            <CategoryFields
                categories={categories}
                canRemoveLast={canRemoveLast}
                onChange={(next) => onChange({ ...layout, categories: next })}
            />
            <p className={s.muted}>{t('Добавляйте ряды сверху вниз. В ряду до 100 позиций через запятую. Дефис или пустая позиция оставляют промежуток.')}</p>
            {rows.map((row, index) => (
                <ManualRowFields
                    key={index}
                    row={row}
                    categories={categories}
                    canRemove={rows.length > 1}
                    onChange={(next) => onChange({ ...layout, rows: rows.map((item, i) => (index === i ? next : item)) })}
                    onRemove={() => onChange({ ...layout, rows: rows.filter((_, i) => i !== index) })}
                />
            ))}
            {!haveUniqueRowLabels(rows) && <p className={s.rowError} role="alert">{t('Номера рядов должны быть уникальными.')}</p>}
            {!hasRowPerCategory(layout) && <p className={s.rowError} role="alert">{t('Добавьте хотя бы один ряд в каждую категорию.')}</p>}
            <div className={s.layoutActions}>
                <Button disabled={rows.length >= MAX_MANUAL_ROWS} onClick={() => onChange({ ...layout, rows: addManualRow(rows) })}>
                    {t('Добавить ряд')}
                </Button>
            </div>
        </div>
    );
});
