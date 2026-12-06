import { $apiPrivate } from '@/shared/api/api';

// Отчёт о продажах сеанса и выгрузка покупателей в CSV.

export interface CategorySales {
    name: string;
    tickets: number;
    revenueCents: number;
    refundedTickets: number;
    refundedCents: number;
}

export interface SalesReport {
    session: { id: number; currency: string };
    seats: { AVAILABLE: number; HELD: number; SOLD: number; BLOCKED: number };
    categories: CategorySales[];
    totals: {
        orders: number;
        tickets: number;
        refundedTickets: number;
        paidCents: number;
        feeCents: number;
        refundedCents: number;
        netCents: number;
    };
}

const BASE = '/ticketing/admin';
const FALLBACK_FILE_NAME = 'buyers.csv';

export const fetchSalesReport = async (sessionId: number): Promise<SalesReport> => {
    const { data } = await $apiPrivate.get<SalesReport>(`${BASE}/sessions/${sessionId}/sales-report`);
    return data;
};

// Имя файла задаёт сервер в Content-Disposition: событие и дата сеанса.
export const readFileName = (disposition: unknown): string => {
    const match = typeof disposition === 'string' ? /filename="?([^";]+)"?/.exec(disposition) : null;
    return match ? match[1] : FALLBACK_FILE_NAME;
};

// Файл содержит имена, почту и телефоны покупателей; сервер отдаёт его только администратору.
export const downloadBuyersCsv = async (sessionId: number) => {
    const response = await $apiPrivate.get(`${BASE}/sessions/${sessionId}/buyers.csv`, { responseType: 'blob' });
    const url = URL.createObjectURL(response.data);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = readFileName(response.headers?.['content-disposition']);
    link.click();
    URL.revokeObjectURL(url);
};
