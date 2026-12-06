import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/shared/ui/Button';
import { ConfirmButton } from '@/shared/ui/ConfirmButton';
import { EventEditForm } from './EventEditForm';
import { classNames } from '@/shared/lib/classNames/classNames';
import s from './TicketingEventsPage.module.scss';
import { SessionForm } from './SessionForm';
import { SessionStatusBadge } from './SessionStatusBadge';
import { TicketDesign } from './TicketDesign';
import type { EventChanges, NewSession, SeatMapOption, SessionSummary, TicketEvent } from './ticketingEventsApi';
import { formatDateTime } from './ticketingFormat';

interface SessionRowProps {
    session: SessionSummary;
    isOpen: boolean;
    onOpen: (sessionId: number) => void;
}

const SessionRow = memo(({ session, isOpen, onOpen }: SessionRowProps) => {
    const { t } = useTranslation();
    const { SOLD = 0, HELD = 0, AVAILABLE = 0 } = session.seatCounts;

    return (
        <li className={classNames(s.sessionRow, { [s.sessionRowActive]: isOpen })}>
            <button type="button" className={s.sessionLink} onClick={() => onOpen(session.id)}>
                {formatDateTime(session.startsAt)}
            </button>
            <span className={s.muted}>{session.seatMap.venue.name}</span>
            <span className={s.muted}>
                {t('продано {{sold}} · удержано {{held}} · свободно {{available}}', { sold: SOLD, held: HELD, available: AVAILABLE })}
            </span>
            <SessionStatusBadge status={session.status} />
        </li>
    );
});

// Что персонал может сделать с событием целиком.
export interface EventManageHandlers {
    onEditEvent: (eventId: number, changes: EventChanges) => Promise<boolean>;
    onSetEventHidden: (eventId: number, hidden: boolean) => void;
    onDeleteEvent: (eventId: number) => void;
    // Перечитать события после действия, которое карточка выполнила сама.
    onRefresh: () => void;
}

interface EventCardProps extends EventManageHandlers {
    event: TicketEvent;
    seatMaps: SeatMapOption[];
    openSessionId: number | null;
    onOpenSession: (sessionId: number) => void;
    onCreateSession: (eventId: number, session: NewSession) => Promise<boolean>;
}

type OpenForm = 'none' | 'session' | 'edit' | 'design';

const EventVisibilityBadge = memo(({ status }: { status: TicketEvent['status'] }) => {
    const { t } = useTranslation();
    if (status === 'ARCHIVED') return <span className={classNames(s.status, {}, [s.statusClosed])}>{t('Скрыто от покупателей')}</span>;
    if (status === 'DRAFT') return <span className={s.status}>{t('Не опубликовано')}</span>;
    return <span className={classNames(s.status, {}, [s.statusOnSale])}>{t('Видно покупателям')}</span>;
});

interface EventToolbarProps extends Pick<EventManageHandlers, 'onSetEventHidden' | 'onDeleteEvent'> {
    event: TicketEvent;
    openForm: OpenForm;
    onToggleForm: (form: OpenForm) => void;
}

const EventToolbar = memo(({ event, openForm, onToggleForm, onSetEventHidden, onDeleteEvent }: EventToolbarProps) => {
    const { t } = useTranslation();
    const isHidden = event.status === 'ARCHIVED';
    const toggle = (form: OpenForm) => onToggleForm(openForm === form ? 'none' : form);

    return (
        <div className={s.actions}>
            <Button onClick={() => toggle('session')}>{openForm === 'session' ? t('Отмена') : t('Новый сеанс')}</Button>
            <Button onClick={() => toggle('edit')}>{t('Изменить')}</Button>
            <Button onClick={() => toggle('design')}>{t('Дизайн билета')}</Button>
            {event.status !== 'DRAFT' && (
                <Button onClick={() => onSetEventHidden(event.id, !isHidden)}>
                    {isHidden ? t('Показать покупателям') : t('Скрыть от покупателей')}
                </Button>
            )}
            <ConfirmButton
                label={t('Удалить событие')}
                question={t('Удалить событие и все его сеансы?')}
                onConfirm={() => onDeleteEvent(event.id)}
            />
        </div>
    );
});

export const EventCard = memo((props: EventCardProps) => {
    const { event, seatMaps, openSessionId, onOpenSession, onCreateSession, onEditEvent, onSetEventHidden, onDeleteEvent, onRefresh } = props;
    const { t } = useTranslation();
    const [openForm, setOpenForm] = useState<OpenForm>('none');
    const closeForm = useCallback(() => setOpenForm('none'), []);

    const handleCreate = useCallback(async (session: NewSession) => {
        const created = await onCreateSession(event.id, session);
        if (created) closeForm();
        return created;
    }, [onCreateSession, event.id, closeForm]);
    const handleEdit = useCallback((changes: EventChanges) => onEditEvent(event.id, changes), [onEditEvent, event.id]);

    return (
        <section className={s.card} aria-label={event.title}>
            <div className={s.cardHeader}>
                <div>
                    <h2 className={s.cardTitle}>{event.title}</h2>
                    <EventVisibilityBadge status={event.status} />
                </div>
                <EventToolbar
                    event={event}
                    openForm={openForm}
                    onToggleForm={setOpenForm}
                    onSetEventHidden={onSetEventHidden}
                    onDeleteEvent={onDeleteEvent}
                />
            </div>
            <code className={s.shortcode}>{`[ddc_tickets event="${event.slug}"]`}</code>
            {openForm === 'edit' && <EventEditForm event={event} onSubmit={handleEdit} onCancel={closeForm} />}
            {openForm === 'design' && <TicketDesign eventId={event.id} hasImage={event.hasTicketImage} onChanged={onRefresh} />}
            {event.sessions.length === 0 && openForm !== 'session' && <span className={s.muted}>{t('Сеансов пока нет.')}</span>}
            <ul className={s.sessionList}>
                {event.sessions.map((session) => (
                    <SessionRow key={session.id} session={session} isOpen={session.id === openSessionId} onOpen={onOpenSession} />
                ))}
            </ul>
            {openForm === 'session' && <SessionForm seatMaps={seatMaps} onSubmit={handleCreate} />}
        </section>
    );
});
