import { FormEvent, memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { StageEdge } from '@/entities/TicketSeatMap';
import { Button, ButtonTheme } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { Select } from '@/shared/ui/Select';
import s from './TicketingVenuesPage.module.scss';
import { ManualSeatMapFields } from './ManualSeatMapFields';
import { countManualSeats, emptyManualLayout, isValidManualLayout, MAX_MAP_CATEGORIES, parseManualLayout } from './manualSeatLayout';
import type { NewSeatMap, SeatBlock } from './ticketingVenuesApi';

const emptyBlock = (): SeatBlock => ({ categoryName: '', rows: 1, seatsPerRow: 10 });

const toCount = (value: string) => Math.max(1, Math.min(100, Math.floor(Number(value)) || 1));

const countSeats = (blocks: SeatBlock[]) => blocks.reduce((total, block) => total + block.rows * block.seatsPerRow, 0);

interface SeatBlockRowProps {
    block: SeatBlock;
    index: number;
    canRemove: boolean;
    onChange: (index: number, patch: Partial<SeatBlock>) => void;
    onRemove: (index: number) => void;
}

const SeatBlockRow = memo(({ block, index, canRemove, onChange, onRemove }: SeatBlockRowProps) => {
    const { t } = useTranslation();

    return (
        <div className={s.blockRow}>
            <Input
                label={t('Категория')}
                value={block.categoryName}
                onChange={(value) => onChange(index, { categoryName: value })}
                fullWidth
            />
            <Input
                label={t('Рядов')}
                type="number"
                value={block.rows}
                onChange={(value) => onChange(index, { rows: toCount(value) })}
            />
            <Input
                label={t('Мест в ряду')}
                type="number"
                value={block.seatsPerRow}
                onChange={(value) => onChange(index, { seatsPerRow: toCount(value) })}
            />
            <Button theme={ButtonTheme.OUTLINE_RED} disabled={!canRemove} onClick={() => onRemove(index)}>
                {t('Убрать')}
            </Button>
        </div>
    );
});

interface BlockFieldsProps {
    blocks: SeatBlock[];
    onChange: (blocks: SeatBlock[]) => void;
}

const BlockFields = memo(({ blocks, onChange }: BlockFieldsProps) => {
    const { t } = useTranslation();
    const changeBlock = useCallback((index: number, patch: Partial<SeatBlock>) => {
        onChange(blocks.map((block, i) => (i === index ? { ...block, ...patch } : block)));
    }, [blocks, onChange]);
    const removeBlock = useCallback((index: number) => {
        onChange(blocks.filter((_, i) => i !== index));
    }, [blocks, onChange]);

    return (
        <div className={s.layoutFields}>
            {blocks.map((block, index) => (
                <SeatBlockRow
                    key={index}
                    block={block}
                    index={index}
                    canRemove={blocks.length > 1}
                    onChange={changeBlock}
                    onRemove={removeBlock}
                />
            ))}
            <div className={s.layoutActions}>
                <Button disabled={blocks.length >= MAX_MAP_CATEGORIES} onClick={() => onChange([...blocks, emptyBlock()])}>
                    {t('Добавить категорию')}
                </Button>
            </div>
        </div>
    );
});

interface SeatMapOptionsProps {
    stageEdge: StageEdge;
    onStageChange: (stageEdge: StageEdge) => void;
    isManual: boolean;
    onModeChange: (manual: boolean) => void;
}

const SeatMapOptions = memo(({ stageEdge, onStageChange, isManual, onModeChange }: SeatMapOptionsProps) => {
    const { t } = useTranslation();

    return (
        <div className={s.formActions}>
            <div className={s.layoutActions} role="group" aria-label={t('Способ создания схемы')}>
                <Button
                    theme={!isManual ? ButtonTheme.BACKGROUND : undefined}
                    aria-pressed={!isManual}
                    onClick={() => onModeChange(false)}
                >
                    {t('По категориям')}
                </Button>
                <Button
                    theme={isManual ? ButtonTheme.BACKGROUND : undefined}
                    aria-pressed={isManual}
                    onClick={() => onModeChange(true)}
                >
                    {t('По рядам')}
                </Button>
            </div>
            <label>
                <Select
                    label={t('Положение сцены')}
                    value={stageEdge}
                    onChange={onStageChange}
                    options={[{ value: 'TOP', content: t('Сверху') }, { value: 'BOTTOM', content: t('Снизу') }]}
                />
            </label>
        </div>
    );
});

interface SeatMapFormProps {
    onSubmit: (seatMap: NewSeatMap) => Promise<boolean>;
}

export const SeatMapForm = memo(({ onSubmit }: SeatMapFormProps) => {
    const { t } = useTranslation();
    const [name, setName] = useState('');
    const [blocks, setBlocks] = useState<SeatBlock[]>([emptyBlock()]);
    const [manualInput, setManualInput] = useState(emptyManualLayout);
    const [isManual, setManual] = useState(false);
    const [stageEdge, setStageEdge] = useState<StageEdge>('TOP');
    const [isSaving, setSaving] = useState(false);
    const manual = parseManualLayout(manualInput);
    const seatCount = isManual ? countManualSeats(manual) : countSeats(blocks);
    const isComplete = isManual ? isValidManualLayout(manual) : blocks.every((block) => block.categoryName.trim());

    const handleSubmit = async (event: FormEvent) => {
        event.preventDefault();
        if (!isComplete || !name.trim()) return;
        const layout = isManual ? manual : { blocks };
        setSaving(true);
        try {
            await onSubmit({ name, stageEdge, ...layout });
        } finally {
            setSaving(false);
        }
    };

    return (
        <form className={s.seatMapForm} onSubmit={handleSubmit}>
            <Input label={t('Название схемы')} value={name} onChange={setName} maxLength={120} fullWidth />
            <SeatMapOptions stageEdge={stageEdge} onStageChange={setStageEdge} isManual={isManual} onModeChange={setManual} />
            {isManual
                ? <ManualSeatMapFields layout={manualInput} onChange={setManualInput} />
                : <BlockFields blocks={blocks} onChange={setBlocks} />}
            <div className={s.formActions}>
                <span className={s.muted}>{t('Всего мест: {{count}}', { count: seatCount })}</span>
                <Button type="submit" theme={ButtonTheme.BACKGROUND} disabled={isSaving || !name.trim() || !isComplete}>
                    {t('Создать схему')}
                </Button>
            </div>
        </form>
    );
});
