import { memo, useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { RoleKey } from '@/entities/Role';
import { formatMoney } from '@/entities/TicketOrder';
import { getUserAuthData } from '@/entities/User';
import { Button } from '@/shared/ui/Button';
import s from './TicketingEventsPage.module.scss';
import { downloadBuyersCsv, fetchSalesReport, type SalesReport } from './salesReportApi';

// Отчёт о продажах сеанса: места, выручка по категориям, возвраты. Открывается по кнопке.

const SeatFacts = memo(({ report }: { report: SalesReport }) => {
    const { t } = useTranslation();
    const { seats } = report;

    return (
        <dl className={s.reportFacts}>
            <dt>{t('Продано')}</dt>
            <dd>{seats.SOLD}</dd>
            <dt>{t('Удерживается')}</dt>
            <dd>{seats.HELD}</dd>
            <dt>{t('Свободно')}</dt>
            <dd>{seats.AVAILABLE}</dd>
            <dt>{t('Заблокировано')}</dt>
            <dd>{seats.BLOCKED}</dd>
        </dl>
    );
});

const CategoryTable = memo(({ report }: { report: SalesReport }) => {
    const { t } = useTranslation();
    const { currency } = report.session;
    if (report.categories.length === 0) return <span className={s.muted}>{t('Оплаченных заказов пока нет.')}</span>;

    return (
        <table className={s.reportTable}>
            <thead>
                <tr>
                    <th scope="col">{t('Категория')}</th>
                    <th scope="col">{t('Билетов')}</th>
                    <th scope="col">{t('Выручка')}</th>
                    <th scope="col">{t('Возвращено билетов')}</th>
                    <th scope="col">{t('Возвращено за билеты')}</th>
                </tr>
            </thead>
            <tbody>
                {report.categories.map((category) => (
                    <tr key={category.name}>
                        <th scope="row">{category.name}</th>
                        <td>{category.tickets}</td>
                        <td>{formatMoney(category.revenueCents, currency)}</td>
                        <td>{category.refundedTickets}</td>
                        <td>{formatMoney(category.refundedCents, currency)}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
});

const MoneyTotals = memo(({ report }: { report: SalesReport }) => {
    const { t } = useTranslation();
    const { totals, session } = report;
    const money = (cents: number) => formatMoney(cents, session.currency);

    return (
        <dl className={s.reportFacts}>
            <dt>{t('Оплаченных заказов')}</dt>
            <dd>{totals.orders}</dd>
            <dt>{t('Оплачено всего')}</dt>
            <dd>{`${money(totals.paidCents)} (${t('в том числе сервисный сбор')} ${money(totals.feeCents)})`}</dd>
            <dt>{t('Возвращено')}</dt>
            <dd>{money(totals.refundedCents)}</dd>
            <dt>{t('Итого после возвратов')}</dt>
            <dd><strong>{money(totals.netCents)}</strong></dd>
        </dl>
    );
});

type DownloadState = 'idle' | 'loading' | 'failed';

const BuyersCsvButton = memo(({ sessionId }: { sessionId: number }) => {
    const { t } = useTranslation();
    const [state, setState] = useState<DownloadState>('idle');
    const download = useCallback(async () => {
        setState('loading');
        try {
            await downloadBuyersCsv(sessionId);
            setState('idle');
        } catch {
            setState('failed');
        }
    }, [sessionId]);

    return (
        <>
            <Button disabled={state === 'loading'} onClick={download}>{t('Скачать список покупателей (CSV)')}</Button>
            {state === 'failed' && <span className={s.error} role="alert">{t('Не удалось скачать файл.')}</span>}
        </>
    );
});

type LoadState = 'loading' | 'ready' | 'failed';

const useSalesReport = (sessionId: number, isOpen: boolean, refreshKey: string) => {
    const [report, setReport] = useState<SalesReport | null>(null);
    const [state, setState] = useState<LoadState>('loading');

    useEffect(() => {
        if (!isOpen) return undefined;
        let isCurrent = true;
        fetchSalesReport(sessionId)
            .then((loaded) => {
                if (!isCurrent) return;
                setReport(loaded);
                setState('ready');
            })
            .catch(() => { if (isCurrent) setState('failed'); });
        return () => { isCurrent = false; };
    }, [sessionId, isOpen, refreshKey]);

    return { report, state };
};

interface SessionSalesReportProps {
    sessionId: number;
    // Меняется, когда на сеансе что-то продано или возвращено: открытый отчёт перечитывается.
    refreshKey: string;
}

export const SessionSalesReport = memo(({ sessionId, refreshKey }: SessionSalesReportProps) => {
    const { t } = useTranslation();
    const isAdmin = useSelector(getUserAuthData)?.role === RoleKey.ADMIN;
    const [isOpen, setIsOpen] = useState(false);
    const { report, state } = useSalesReport(sessionId, isOpen, refreshKey);

    return (
        <section className={s.report} aria-label={t('Отчёт о продажах')}>
            <div className={s.reportActions}>
                <Button onClick={() => setIsOpen((open) => !open)} aria-expanded={isOpen}>
                    {isOpen ? t('Скрыть отчёт') : t('Отчёт о продажах')}
                </Button>
                {/* Файл с персональными данными покупателей сервер отдаёт только администратору. */}
                {isAdmin && <BuyersCsvButton sessionId={sessionId} />}
            </div>
            {isOpen && state === 'loading' && !report && <span className={s.muted}>{t('Считаем продажи…')}</span>}
            {isOpen && state === 'failed' && <span className={s.error} role="alert">{t('Не удалось загрузить отчёт.')}</span>}
            {isOpen && report && state !== 'failed' && (
                <>
                    <SeatFacts report={report} />
                    <CategoryTable report={report} />
                    <MoneyTotals report={report} />
                </>
            )}
        </section>
    );
});
