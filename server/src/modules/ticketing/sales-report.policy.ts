// Отчёт о продажах сеанса: места, выручка по категориям, возвраты и выгрузка покупателей в CSV.
// Чистые функции, без I/O.

export interface ReportItem {
    status: string;
    sectionLabel: string;
    rowLabel: string;
    seatLabel: string;
    categoryName: string;
    priceCents: number;
    ticket: { shortCode: string; status: string } | null;
    // Возврат, в который попало место; COMPLETED — деньги действительно вернулись.
    refund: { status: string } | null;
}

export interface ReportOrder {
    number: string;
    status: string;
    reviewReason: string | null;
    buyerName: string;
    buyerEmail: string;
    buyerPhone: string | null;
    totalCents: number;
    feeCents: number;
    refundedCents: number;
    paidAt: Date | null;
    items: ReportItem[];
}

export interface CategorySales {
    name: string;
    // Места, по которым сейчас действуют билеты.
    tickets: number;
    revenueCents: number;
    refundedTickets: number;
    refundedCents: number;
}

export interface SalesTotals {
    // Заказы, которые были оплачены, включая возвращённые позже.
    orders: number;
    tickets: number;
    refundedTickets: number;
    paidCents: number;
    // Сервисный сбор внутри paidCents.
    feeCents: number;
    refundedCents: number;
    // Что осталось у организатора: оплачено минус возвращено.
    netCents: number;
}

export type SeatCounts = Record<'AVAILABLE' | 'HELD' | 'SOLD' | 'BLOCKED', number>;

export interface SalesReport {
    seats: SeatCounts;
    categories: CategorySales[];
    totals: SalesTotals;
}

// Заказ на разборе в отчёт не входит: его деньги ещё не признаны выручкой.
const PAID_ONCE = ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'];

// Поздняя оплата на занятые места — не продажа: мест и билетов у заказа не было, деньги возвращены.
// После возврата такой заказ тоже REFUNDED, поэтому отличается по причине разбора.
export const wasPaid = (order: { status: string; reviewReason: string | null }): boolean => (
    PAID_ONCE.includes(order.status) && order.reviewReason !== 'LATE_PAYMENT'
);

const holdsTicket = (item: ReportItem): boolean => item.ticket?.status === 'VALID' || item.ticket?.status === 'USED';

// В файл покупателей попадает и заказ на разборе, если по нему действуют билеты (например,
// после chargeback): этих гостей ждут на входе.
const isGuestOrder = (order: ReportOrder): boolean => wasPaid(order) || order.items.some(holdsTicket);

const isSold = (item: ReportItem): boolean => item.status === 'ACTIVE';
const isRefunded = (item: ReportItem): boolean => item.status === 'REFUNDED';
const sumPrices = (items: ReportItem[]): number => items.reduce((total, item) => total + item.priceCents, 0);

const categorySales = (name: string, items: ReportItem[]): CategorySales => {
    const sold = items.filter(isSold);
    const refunded = items.filter(isRefunded);
    // Билет аннулируется сразу, а деньги считаются возвращёнными только после подтверждения Mollie.
    const settled = refunded.filter((item) => item.refund?.status === 'COMPLETED');
    return { name, tickets: sold.length, revenueCents: sumPrices(sold), refundedTickets: refunded.length, refundedCents: sumPrices(settled) };
};

const salesByCategory = (items: ReportItem[]): CategorySales[] => {
    const names = Array.from(new Set(items.map((item) => item.categoryName))).sort((first, second) => first.localeCompare(second));
    return names.map((name) => categorySales(name, items.filter((item) => item.categoryName === name)));
};

const sumOrders = (orders: ReportOrder[], pick: (order: ReportOrder) => number): number => (
    orders.reduce((total, order) => total + pick(order), 0)
);

const salesTotals = (orders: ReportOrder[], items: ReportItem[]): SalesTotals => {
    const paidCents = sumOrders(orders, (order) => order.totalCents);
    const refundedCents = sumOrders(orders, (order) => order.refundedCents);
    return {
        orders: orders.length,
        tickets: items.filter(isSold).length,
        refundedTickets: items.filter(isRefunded).length,
        paidCents,
        feeCents: sumOrders(orders, (order) => order.feeCents),
        refundedCents,
        netCents: paidCents - refundedCents,
    };
};

const EMPTY_SEATS: SeatCounts = { AVAILABLE: 0, HELD: 0, SOLD: 0, BLOCKED: 0 };

export const buildSalesReport = (seatCounts: Partial<SeatCounts>, orders: ReportOrder[]): SalesReport => {
    const paid = orders.filter(wasPaid);
    const items = paid.flatMap((order) => order.items);
    return { seats: { ...EMPTY_SEATS, ...seatCounts }, categories: salesByCategory(items), totals: salesTotals(paid, items) };
};

// Имя покупателя приходит с витрины. Ячейка, которая начинается с =, +, -, @, табуляции или
// возврата каретки, в Excel исполняется как формула — апостроф делает её текстом.
const FORMULA_START = /^[=+\-@\t\r]/;

const csvCell = (value: string | number | null): string => {
    const text = value === null ? '' : String(value);
    const safe = FORMULA_START.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
};

export const toCsv = (rows: (string | number | null)[][]): string => (
    `﻿${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`
);

const CSV_HEADER = [
    'Order', 'Order status', 'Paid at', 'Buyer', 'Email', 'Phone',
    'Section', 'Row', 'Seat', 'Category', 'Price', 'Seat status', 'Ticket code', 'Ticket status',
];

const CENTS = 100;
const money = (cents: number): string => (cents / CENTS).toFixed(2);

const buyerRow = (order: ReportOrder, item: ReportItem): (string | number | null)[] => [
    order.number, order.status, order.paidAt ? order.paidAt.toISOString() : '', order.buyerName, order.buyerEmail, order.buyerPhone,
    item.sectionLabel, item.rowLabel, item.seatLabel, item.categoryName, money(item.priceCents),
    item.status, item.ticket?.shortCode ?? '', item.ticket?.status ?? '',
];

// Одна строка — одно место заказа с билетами или возвратом: по такому списку сверяют гостей и возвраты.
export const buildBuyersCsv = (orders: ReportOrder[]): string => toCsv([
    CSV_HEADER,
    ...orders.filter(isGuestOrder).flatMap((order) => order.items.map((item) => buyerRow(order, item))),
]);
