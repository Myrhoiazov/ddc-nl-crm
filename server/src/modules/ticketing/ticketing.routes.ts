import express from 'express';
import { UserRole } from '@prisma/client';
import { asyncHandler, isToken, requireRole } from '../auth/auth.middleware';
import {
    cloneSeatMapController,
    createSeatMapController,
    createVenueController,
    getSeatMapController,
    listVenuesController,
    publishSeatMapController,
    updateSeatsController,
} from './venue.controller';
import { countAttentionController, listAttentionController } from './attention.controller';
import { checkInStatsController, scanTicketController, undoCheckInController } from './checkin.controller';
import {
    changeSessionStatusController,
    createEventController,
    createSessionController,
    getSessionController,
    listEventsController,
    publishSessionController,
} from './event.controller';
import {
    deleteEventController,
    deleteSeatMapController,
    deleteSessionController,
    deleteVenueController,
    getOrderCardController,
    listSessionOrdersController,
    renameSeatMapController,
    searchOrdersController,
    setEventVisibilityController,
    updateEventController,
    updateSessionController,
    updateVenueController,
} from './manage.controller';
import { mollieWebhookController } from './payment.controller';
import { fakeCheckoutPageController, fakeCheckoutSettleController } from './payment.fake-checkout';
import { requestRefundController, retryRefundController } from './refund.controller';
import { blockSessionSeatsController } from './seat-block.controller';
import { sessionBuyersCsvController, sessionSalesReportController } from './sales-report.controller';
import { resendTicketsController } from './ticket-delivery.controller';
import {
    receiveTicketImage, removeTicketImageController, ticketPreviewController, uploadTicketImageController,
} from './ticket-design.controller';
import publicRouter from './public.routes';

// Административный API Ticketing: сессия + CSRF (общая middleware) + явная роль на каждом маршруте.
const router = express.Router();
const staff = [asyncHandler(isToken), requireRole(UserRole.ADMIN, UserRole.MANAGER)];
// Выгрузки с персональными данными покупателей — только администратору.
const adminOnly = [asyncHandler(isToken), requireRole(UserRole.ADMIN)];

router.get('/admin/venues', ...staff, asyncHandler(listVenuesController));
router.post('/admin/venues', ...staff, asyncHandler(createVenueController));
router.post('/admin/venues/:venueId/seat-maps', ...staff, asyncHandler(createSeatMapController));
router.get('/admin/seat-maps/:seatMapId', ...staff, asyncHandler(getSeatMapController));
router.post('/admin/seat-maps/:seatMapId/publish', ...staff, asyncHandler(publishSeatMapController));
router.post('/admin/seat-maps/:seatMapId/seats', ...staff, asyncHandler(updateSeatsController));
router.post('/admin/seat-maps/:seatMapId/clone', ...staff, asyncHandler(cloneSeatMapController));

router.patch('/admin/venues/:venueId', ...staff, asyncHandler(updateVenueController));
router.delete('/admin/venues/:venueId', ...staff, asyncHandler(deleteVenueController));
router.patch('/admin/seat-maps/:seatMapId', ...staff, asyncHandler(renameSeatMapController));
router.delete('/admin/seat-maps/:seatMapId', ...staff, asyncHandler(deleteSeatMapController));

router.get('/admin/events', ...staff, asyncHandler(listEventsController));
router.patch('/admin/events/:eventId', ...staff, asyncHandler(updateEventController));
router.post('/admin/events/:eventId/visibility', ...staff, asyncHandler(setEventVisibilityController));
router.delete('/admin/events/:eventId', ...staff, asyncHandler(deleteEventController));
router.patch('/admin/sessions/:sessionId', ...staff, asyncHandler(updateSessionController));
router.delete('/admin/sessions/:sessionId', ...staff, asyncHandler(deleteSessionController));
router.get('/admin/sessions/:sessionId/orders', ...staff, asyncHandler(listSessionOrdersController));
router.post('/admin/events', ...staff, asyncHandler(createEventController));
router.post('/admin/events/:eventId/sessions', ...staff, asyncHandler(createSessionController));
router.get('/admin/sessions/:sessionId', ...staff, asyncHandler(getSessionController));
router.post('/admin/sessions/:sessionId/publish', ...staff, asyncHandler(publishSessionController));
router.post('/admin/sessions/:sessionId/status', ...staff, asyncHandler(changeSessionStatusController));

// Дизайн билета события: квадратная картинка и предпросмотр готового билета.
router.post('/admin/events/:eventId/ticket-image', ...staff, receiveTicketImage, asyncHandler(uploadTicketImageController));
router.delete('/admin/events/:eventId/ticket-image', ...staff, asyncHandler(removeTicketImageController));
router.get('/admin/events/:eventId/ticket-preview.pdf', ...staff, asyncHandler(ticketPreviewController));

// Ручная блокировка и разблокировка свободных мест сеанса, с причиной и записью в аудит.
router.post('/admin/sessions/:sessionId/seats/block', ...staff, asyncHandler(blockSessionSeatsController));

// Отчёт о продажах сеанса; файл с покупателями содержит имена, почту и телефоны.
router.get('/admin/sessions/:sessionId/sales-report', ...staff, asyncHandler(sessionSalesReportController));
router.get('/admin/sessions/:sessionId/buyers.csv', ...adminOnly, asyncHandler(sessionBuyersCsvController));

// Поиск заказа по номеру, email, имени или коду билета и карточка заказа с историей.
router.get('/admin/orders', ...staff, asyncHandler(searchOrdersController));
router.get('/admin/orders/:orderId', ...staff, asyncHandler(getOrderCardController));

router.post('/admin/orders/:orderId/resend', ...staff, asyncHandler(resendTicketsController));

// Публичный API витрины — без роли персонала, см. public.routes.ts.
// Возвраты: только вручную, целиком или за часть мест.
router.post('/admin/orders/:orderId/refunds', ...staff, asyncHandler(requestRefundController));
router.post('/admin/refunds/:refundId/retry', ...staff, asyncHandler(retryRefundController));

// «Требуют внимания»: заказы на ручном разборе и возвраты без подтверждения Mollie.
router.get('/admin/attention', ...staff, asyncHandler(listAttentionController));
router.get('/admin/attention/count', ...staff, asyncHandler(countAttentionController));

// Проверка билетов на входе.
router.post('/admin/check-in/scan', ...staff, asyncHandler(scanTicketController));
router.post('/admin/check-in/tickets/:ticketId/undo', ...staff, asyncHandler(undoCheckInController));
router.get('/admin/check-in/sessions/:sessionId/stats', ...staff, asyncHandler(checkInStatsController));

router.use('/public', publicRouter);
router.post('/webhooks/mollie', asyncHandler(mollieWebhookController));
// Тестовая оплата для разработки: без флага оба маршрута отвечают 404.
router.get('/dev/fake-checkout', asyncHandler(fakeCheckoutPageController));
router.get('/dev/fake-checkout/settle', asyncHandler(fakeCheckoutSettleController));

export default router;
