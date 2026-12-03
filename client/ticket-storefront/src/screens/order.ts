import { ApiError, fetchOrder, fetchTickets, fetchTicketsPdf } from '../api';
import type { ScreenContext } from '../context';
import { h, replaceContent } from '../dom';
import { fill, formatPrice, formatSessionTime } from '../format';
import type { Messages } from '../i18n';
import { forgetOrderToken, rememberLocale, rememberOrderToken } from '../order/order-ref';
import { createRecoveryForm } from '../order/recovery-form';
import { orderViewOf, statusPollDelay, type OrderView } from '../order/status';
import type { OrderItem, PublicOrder, PublicTicket } from '../types';
import { describeFailure, renderFailure, renderLoading } from './state';

// Заказ по токену: состав, серверная сумма и то, что покупателю делать дальше. Сюда же
// возвращает оплата и ведёт ссылка из письма восстановления.

interface OrderScreen {
    container: HTMLElement;
    context: ScreenContext;
    orderToken: string;
}

interface SeatLabels {
    sectionLabel: string;
    rowLabel: string;
    seatLabel: string;
}

const seatText = (seat: SeatLabels, messages: Messages): string => fill(
    seat.sectionLabel ? messages.seatNameWithSection : messages.seatName,
    { section: seat.sectionLabel, row: seat.rowLabel, seat: seat.seatLabel },
);

const money = (cents: number, order: PublicOrder, context: ScreenContext): string => formatPrice(cents, order.currency, context.locale);

const renderItem = (item: OrderItem, order: PublicOrder, context: ScreenContext): HTMLElement => h(
    'li',
    { class: 'cart__line' },
    h('span', {}, seatText(item, context.messages)),
    h('span', { class: 'cart__category' }, item.categoryName),
    h('strong', {}, money(item.priceCents, order, context)),
);

const totalLine = (label: string, value: string, strong = false): HTMLElement => h(
    'p', { class: strong ? 'order__sum order__sum--total' : 'order__sum' }, h('span', {}, label), h('strong', {}, value),
);

// «К оплате» верно только для заказа, который ещё можно оплатить.
const totalLabel = (order: PublicOrder, messages: Messages): string => {
    const view = orderViewOf(order);
    if (view === 'awaiting') return messages.orderTotal;
    return view === 'paid' ? messages.orderTotalPaid : messages.orderTotalPlain;
};

// Суммы — из ответа сервера. Сбор показан отдельной строкой, только если он не нулевой.
const renderTotals = (order: PublicOrder, context: ScreenContext): HTMLElement => {
    const { messages } = context;
    return h(
        'div',
        { class: 'order__totals' },
        order.feeCents > 0 && totalLine(messages.orderSubtotal, money(order.subtotalCents, order, context)),
        order.feeCents > 0 && totalLine(messages.orderFee, money(order.feeCents, order, context)),
        totalLine(totalLabel(order, messages), money(order.totalCents, order, context), true),
    );
};

// Оплата открывается на верхнем уровне, не во фрейме: Mollie нельзя встраивать, а браузер
// разрешает фрейму менять адрес окна только по явному действию покупателя — отсюда ссылка-кнопка.
const renderAwaiting = (order: PublicOrder, screen: OrderScreen): HTMLElement => {
    const { messages, locale, links } = screen.context;
    const payable = Boolean(order.checkoutUrl);
    return h(
        'div',
        { class: 'order__pay' },
        h('p', { class: 'order__status', attrs: { role: 'status' } }, messages.orderAwaiting),
        payable && h('p', { class: 'order__deadline' }, fill(messages.orderPayBefore, { time: formatSessionTime(order.paymentDeadlineAt, locale) })),
        payable && h('a', { class: 'button button--primary button--wide', attrs: { href: links.pay(screen.orderToken), target: '_top' } }, messages.payButton),
    );
};

const TICKET_NOTE: Record<PublicTicket['status'], (messages: Messages) => string | null> = {
    VALID: () => null,
    USED: (messages) => messages.ticketUsed,
    VOID: (messages) => messages.ticketVoid,
};

const renderTicket = (ticket: PublicTicket, messages: Messages): HTMLElement => {
    const note = TICKET_NOTE[ticket.status]?.(messages) ?? null;
    return h(
        'li',
        { class: 'cart__line' },
        h('span', {}, seatText(ticket.seat, messages)),
        h('span', { class: 'cart__category' }, ticket.seat.categoryName),
        note && h('span', { class: 'badge badge--closed' }, note),
    );
};

const saveBlob = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const link = h('a', { attrs: { href: url, download: fileName } });
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
};

const renderDownload = (order: PublicOrder, screen: OrderScreen): HTMLElement => {
    const { messages } = screen.context;
    const error = h('p', { class: 'field__error', attrs: { role: 'alert' } });
    const button = h('button', { class: 'button button--primary button--wide', attrs: { type: 'button' } }, messages.downloadPdf);
    button.addEventListener('click', async () => {
        button.disabled = true;
        error.textContent = '';
        try {
            saveBlob(await fetchTicketsPdf(screen.orderToken), `tickets-${order.number}.pdf`);
        } catch {
            error.textContent = messages.downloadFailed;
        }
        button.disabled = false;
    });
    return h('div', { class: 'order__pay' }, button, error);
};

// Письмо обещается, только когда сервер его действительно отправляет; иначе билеты нужно сохранить.
const paidNote = (order: PublicOrder, messages: Messages): string => (
    `${messages.orderPaid} ${order.ticketsByEmail ? messages.ticketsByEmail : messages.ticketsKeep}`
);

// Билеты подгружаются отдельным запросом; если он не удался, остаётся скачивание PDF и письмо.
const renderPaid = (order: PublicOrder, screen: OrderScreen): HTMLElement => {
    const { messages, scope } = screen.context;
    const tickets = h('ul', { class: 'cart__lines' });
    void fetchTickets(screen.orderToken).then((bundle) => {
        if (scope.alive) tickets.replaceChildren(...bundle.tickets.map((ticket) => renderTicket(ticket, messages)));
    }).catch(() => undefined);
    return h(
        'div',
        { class: 'order__pay' },
        h('p', { class: 'notice notice--success', attrs: { role: 'status' } }, paidNote(order, messages)),
        order.status === 'PARTIALLY_REFUNDED' && h('p', { class: 'order__status' }, messages.orderPartlyRefunded),
        h('h2', { class: 'cart__heading' }, messages.ticketsHeading),
        tickets,
        renderDownload(order, screen),
    );
};

const statusNote = (text: string): HTMLElement => h('p', { class: 'order__status', attrs: { role: 'status' } }, text);

const RENDER_BY_VIEW: Record<OrderView, (order: PublicOrder, screen: OrderScreen) => HTMLElement> = {
    awaiting: renderAwaiting,
    paid: renderPaid,
    expired: (_order, screen) => statusNote(screen.context.messages.orderExpired),
    cancelled: (_order, screen) => statusNote(screen.context.messages.orderCancelled),
    review: (_order, screen) => statusNote(screen.context.messages.orderReview),
    refunded: (_order, screen) => statusNote(screen.context.messages.orderRefunded),
};

const buildOrderView = (order: PublicOrder, screen: OrderScreen): HTMLElement => h(
    'article',
    { class: 'order' },
    h('h1', { class: 'event__title' }, fill(screen.context.messages.orderHeading, { number: order.number })),
    // У оплаченного заказа места показаны билетами ниже, повторять их списком незачем.
    orderViewOf(order) !== 'paid' && h('ul', { class: 'cart__lines' }, ...order.items.map((item) => renderItem(item, order, screen.context))),
    renderTotals(order, screen.context),
    RENDER_BY_VIEW[orderViewOf(order)](order, screen),
);

// Опрос остановился, а оплата так и не подтверждена: покупатель может обновить статус сам.
const renderSlowConfirmation = (order: PublicOrder, screen: OrderScreen): HTMLElement => {
    const { messages } = screen.context;
    const note = order.ticketsByEmail ? `${messages.orderAwaitingSlow} ${messages.ticketsByEmail}` : messages.orderAwaitingSlow;
    return h(
        'div',
        { class: 'order__pay' },
        h('p', { class: 'order__status', attrs: { role: 'status' } }, note),
        h('button', { class: 'button button--secondary', attrs: { type: 'button' }, onClick: () => { void loadOrder(screen); } }, messages.refreshStatus),
    );
};

// Пока заказ ждёт оплаты, страница сама узнаёт о подтверждении и перерисовывается только
// при смене статуса: ожидающий экран не мигает и не сбивает экранного диктора.
const watchOrder = (order: PublicOrder, screen: OrderScreen, attempt = 0) => {
    const { scope } = screen.context;
    const delay = statusPollDelay(attempt);
    if (delay === null) {
        screen.container.querySelector('.order')?.append(renderSlowConfirmation(order, screen));
        return;
    }
    const timer = setTimeout(async () => {
        const fresh = await fetchOrder(screen.orderToken).catch(() => order);
        if (!scope.alive) return;
        if (orderViewOf(fresh) === 'awaiting') watchOrder(fresh, screen, attempt + 1);
        else showOrder(fresh, screen);
    }, delay);
    scope.onDispose(() => clearTimeout(timer));
};

// Заказ, по которому билетов уже не будет: его токен в браузере больше не нужен.
const WITHOUT_TICKETS: OrderView[] = ['expired', 'cancelled', 'refunded'];

function showOrder(order: PublicOrder, screen: OrderScreen) {
    if (WITHOUT_TICKETS.includes(orderViewOf(order))) forgetOrderToken();
    replaceContent(screen.container, buildOrderView(order, screen));
    screen.context.onShown(screen.container);
    if (orderViewOf(order) === 'awaiting') watchOrder(order, screen);
}

// Без токена или с неизвестным токеном страница не показывает ничего о заказе: только
// объяснение и форму восстановления. Так бывает, когда оплата завершилась в другом браузере.
export const showRecovery = (container: HTMLElement, context: ScreenContext) => {
    const { messages } = context;
    replaceContent(
        container,
        h(
            'article',
            { class: 'order' },
            h('h1', { class: 'event__title' }, messages.recoveryHeading),
            h('p', { class: 'order__status' }, messages.recoveryIntro),
            createRecoveryForm(context),
        ),
    );
    context.onShown(container);
};

const HTTP_NOT_FOUND = 404;

async function loadOrder(screen: OrderScreen): Promise<void> {
    const { container, context, orderToken } = screen;
    renderLoading(container, context);
    try {
        const order = await fetchOrder(orderToken);
        if (context.scope.alive) showOrder(order, screen);
    } catch (error) {
        if (!context.scope.alive) return;
        if (error instanceof ApiError && error.status === HTTP_NOT_FOUND) {
            forgetOrderToken();
            showRecovery(container, context);
        }
        else renderFailure(container, context, describeFailure(error, context.messages), () => { void loadOrder(screen); });
    }
}

export const renderOrderScreen = async (container: HTMLElement, context: ScreenContext, orderToken: string | null): Promise<void> => {
    if (orderToken) await loadOrder({ container, context, orderToken });
    else showRecovery(container, context);
};

// Адрес оплаты — https у платёжного провайдера либо страница тестовой оплаты на этом же сервере
// (разработка). Другие схемы и адреса не открываются.
const isSafeCheckoutUrl = (url: string | null): url is string => {
    if (!url) return false;
    try {
        const target = new URL(url, window.location.href);
        return target.protocol === 'https:' || target.origin === window.location.origin;
    } catch {
        return false;
    }
};

// Промежуточная страница верхнего уровня перед оплатой. Адрес оплаты берётся только из ответа
// сервера по токену заказа, из URL он не читается — открытого редиректа здесь нет.
export const renderPayScreen = async (container: HTMLElement, context: ScreenContext, orderToken: string | null): Promise<void> => {
    if (!orderToken) {
        showRecovery(container, context);
        return;
    }
    replaceContent(container, h('p', { class: 'state state--loading', attrs: { role: 'status' } }, context.messages.payRedirecting));
    try {
        const order = await fetchOrder(orderToken);
        if (!context.scope.alive) return;
        // Токен и язык должны пережить уход на оплату: страница возврата их в адресе не получит.
        rememberOrderToken(orderToken);
        rememberLocale(context.locale);
        if (order.status === 'PENDING_PAYMENT' && isSafeCheckoutUrl(order.checkoutUrl)) context.leaveTo(order.checkoutUrl);
        else context.navigate(context.links.order(orderToken), { replace: true });
    } catch {
        if (context.scope.alive) await renderOrderScreen(container, context, orderToken);
    }
};
