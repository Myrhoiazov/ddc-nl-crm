import { ChangeEvent, memo, useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { readRejectionReason } from '@/entities/TicketOrder';
import { Button } from '@/shared/ui/Button';
import { ConfirmButton } from '@/shared/ui/ConfirmButton';
import s from './TicketingEventsPage.module.scss';
import {
    deleteTicketImage, fetchTicketPreviewUrl, postTicketImage, TICKET_IMAGE_ACCEPT, TICKET_IMAGE_MAX_BYTES,
} from './ticketDesignApi';

// Дизайн билета события: картинка необязательна. На билете она — квадрат во всю ширину листа.

const useDesignErrorText = () => {
    const { t } = useTranslation();
    return useCallback((reason: string | null): string => {
        const texts: Record<string, string> = {
            NOT_SQUARE: t('Картинка должна быть квадратной.'),
            TOO_SMALL: t('Картинка слишком маленькая: нужно не меньше 600×600 пикселей.'),
            TOO_MANY_PIXELS: t('Картинка слишком большая: не больше 6000×6000 пикселей.'),
            NOT_AN_IMAGE: t('Нужен файл PNG или JPEG.'),
            TOO_LARGE: t('Файл больше 5 МБ.'),
        };
        return texts[reason ?? ''] ?? t('Не удалось сохранить картинку. Попробуйте ещё раз.');
    }, [t]);
};

interface TicketDesignProps {
    eventId: number;
    hasImage: boolean;
    // Перечитать события: у карточки меняется признак «есть картинка».
    onChanged: () => void;
}

const useTicketImageActions = ({ eventId, onChanged }: TicketDesignProps) => {
    const errorText = useDesignErrorText();
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState('');

    const run = useCallback(async (action: () => Promise<void>) => {
        setIsSaving(true);
        setError('');
        try {
            await action();
            onChanged();
        } catch (failure) {
            setError(errorText(readRejectionReason(failure)));
        }
        setIsSaving(false);
    }, [onChanged, errorText]);

    const upload = useCallback((file: File) => {
        // Слишком большой файл не отправляется вовсе: сервер всё равно его не примет.
        if (file.size > TICKET_IMAGE_MAX_BYTES) return setError(errorText('TOO_LARGE'));
        return run(() => postTicketImage(eventId, file));
    }, [run, eventId, errorText]);
    const remove = useCallback(() => run(() => deleteTicketImage(eventId)), [run, eventId]);

    return { isSaving, error, upload, remove };
};

// Вкладка открывается сразу по нажатию, а PDF подставляется после загрузки: иначе браузер
// сочтёт окно всплывающим и не откроет его.
const openPreview = async (eventId: number): Promise<boolean> => {
    const tab = window.open('about:blank', '_blank');
    try {
        const url = await fetchTicketPreviewUrl(eventId);
        if (tab) tab.location.href = url;
        return Boolean(tab);
    } catch {
        tab?.close();
        return false;
    }
};

const PreviewButton = memo(({ eventId }: { eventId: number }) => {
    const { t } = useTranslation();
    const [hasFailed, setHasFailed] = useState(false);
    const show = useCallback(async () => setHasFailed(!(await openPreview(eventId))), [eventId]);

    return (
        <>
            <Button onClick={show}>{t('Посмотреть билет')}</Button>
            {hasFailed && <span className={s.error} role="alert">{t('Не удалось открыть образец билета.')}</span>}
        </>
    );
});

export const TicketDesign = memo((props: TicketDesignProps) => {
    const { eventId, hasImage } = props;
    const { t } = useTranslation();
    const input = useRef<HTMLInputElement>(null);
    const { isSaving, error, upload, remove } = useTicketImageActions(props);
    const handleFile = useCallback((event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        // Тот же файл можно выбрать ещё раз после исправления.
        event.target.value = '';
        if (file) upload(file);
    }, [upload]);

    return (
        <section className={s.ticketDesign} aria-label={t('Дизайн билета')}>
            <strong>{hasImage ? t('Билет с картинкой') : t('Билет без картинки')}</strong>
            <span className={s.muted}>
                {t('Картинка необязательна. Нужна квадратная, PNG или JPEG, не меньше 600×600 пикселей (лучше 1600×1600) и не больше 5 МБ; на билете она занимает квадрат во всю ширину листа. Смена картинки меняет и уже купленные билеты.')}
            </span>
            <input ref={input} type="file" accept={TICKET_IMAGE_ACCEPT} hidden aria-label={t('Файл картинки билета')} onChange={handleFile} />
            {error && <span className={s.error} role="alert">{error}</span>}
            <div className={s.reportActions}>
                <Button disabled={isSaving} onClick={() => input.current?.click()}>
                    {hasImage ? t('Заменить картинку') : t('Загрузить картинку')}
                </Button>
                {hasImage && (
                    <ConfirmButton
                        label={t('Убрать картинку')}
                        question={t('Убрать картинку с билетов этого события?')}
                        confirmLabel={t('Да, убрать')}
                        disabled={isSaving}
                        onConfirm={remove}
                    />
                )}
                <PreviewButton eventId={eventId} />
            </div>
        </section>
    );
});
