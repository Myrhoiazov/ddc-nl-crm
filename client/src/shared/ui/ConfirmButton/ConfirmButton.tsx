import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ButtonTheme } from '../Button';
import s from './ConfirmButton.module.scss';

interface ConfirmButtonProps {
    label: string;
    question: string;
    // Подпись подтверждающей кнопки; по умолчанию — «Да, удалить».
    confirmLabel?: string;
    disabled?: boolean;
    onConfirm: () => void;
}

// Удаление в два шага: первое нажатие спрашивает, второе выполняет. Без системного диалога.
// Необратимое действие в два шага: первое нажатие спрашивает, второе выполняет.
export const ConfirmButton = memo(({ label, question, confirmLabel, disabled, onConfirm }: ConfirmButtonProps) => {
    const { t } = useTranslation();
    const [isAsking, setIsAsking] = useState(false);
    const confirm = useCallback(() => {
        setIsAsking(false);
        onConfirm();
    }, [onConfirm]);

    if (!isAsking) return <Button theme={ButtonTheme.OUTLINE_RED} disabled={disabled} onClick={() => setIsAsking(true)}>{label}</Button>;

    return (
        <span className={s.confirm} role="alertdialog" aria-label={question}>
            <span className={s.confirmQuestion}>{question}</span>
            <Button theme={ButtonTheme.OUTLINE_RED} onClick={confirm}>{confirmLabel ?? t('Да, удалить')}</Button>
            <Button onClick={() => setIsAsking(false)}>{t('Отмена')}</Button>
        </span>
    );
});
