import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/shared/ui/Button';
import { classNames } from '@/shared/lib/classNames/classNames';
import s from './TicketingCheckInPage.module.scss';
import type { CheckInOutcome, CheckInResult, CheckInTicket } from './ticketingCheckInApi';

const formatTime = (iso: string) => new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(iso));

const TicketFacts = memo(({ ticket }: { ticket: CheckInTicket }) => {
    const { t } = useTranslation();
    const seat = [ticket.seat.sectionLabel, `${t('ряд')} ${ticket.seat.rowLabel}`, `${t('место')} ${ticket.seat.seatLabel}`]
        .filter(Boolean).join(', ');

    return (
        <dl className={s.facts}>
            <dt>{t('Место')}</dt>
            <dd>{`${seat} · ${ticket.seat.categoryName}`}</dd>
            <dt>{t('Покупатель')}</dt>
            <dd>{ticket.buyerName}</dd>
            <dt>{t('Заказ')}</dt>
            <dd>{`${ticket.orderNumber} · ${ticket.shortCode}`}</dd>
        </dl>
    );
});

interface CheckInResultCardProps {
    outcome: CheckInOutcome;
    onUndo: (ticketId: number) => void;
}

// Итог сканирования крупно: контролёр должен понять его с одного взгляда.
export const CheckInResultCard = memo(({ outcome, onUndo }: CheckInResultCardProps) => {
    const { t } = useTranslation();
    const { result, ticket } = outcome;
    const titles: Record<CheckInResult, string> = {
        OK: t('Проход разрешён'),
        ALREADY_USED: t('Билет уже использован'),
        VOID: t('Билет аннулирован'),
        WRONG_SESSION: t('Билет на другой сеанс'),
        NOT_FOUND: t('Билет не найден'),
    };
    const isAdmitted = result === 'OK';

    return (
        <section className={classNames(s.result, { [s.resultOk]: isAdmitted, [s.resultRefused]: !isAdmitted })} role="alert">
            <h2 className={s.resultTitle}>{titles[result]}</h2>
            {result === 'ALREADY_USED' && ticket?.usedAt && (
                <p className={s.resultNote}>{`${t('Проход отмечен в')} ${formatTime(ticket.usedAt)}`}</p>
            )}
            {ticket && <TicketFacts ticket={ticket} />}
            {isAdmitted && ticket && <Button onClick={() => onUndo(ticket.id)}>{t('Отменить проход')}</Button>}
        </section>
    );
});
