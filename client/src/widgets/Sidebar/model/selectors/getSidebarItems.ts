import { createSelector } from "@reduxjs/toolkit";
import { getUserAuthData } from "@/entities/User";
import { RoutePath } from "@/shared/config/routeConfig/routeConfig";
import Main from '@/shared/assets/icons/main.svg';
import Clients from '@/shared/assets/icons/clients.svg';
import Transactions from '@/shared/assets/icons/transactions.svg';
import Choreographers from '@/shared/assets/icons/choreographers.svg';
import Schedule from '@/shared/assets/icons/calendar-20-20.svg';
import Students from '@/shared/assets/icons/students.svg';
import Company from '@/shared/assets/icons/company.svg';
import ContentHub from '@/shared/assets/icons/content-hub.svg';
import CrmSettings from '@/shared/assets/icons/crm-settings.svg';
import Mail from '@/shared/assets/icons/mail-20-20.svg';
import Bell from '@/shared/assets/icons/bell.svg';
import Wallet from '@/shared/assets/icons/wallet.svg';
import Euro from '@/shared/assets/icons/euro.svg';
import { SidebarItemType } from "../types/sidebar";
import { RoleKey } from "@/entities/Role";

// Группы без условий по роли — статичные, поэтому вынесены из селектора.
const danceSchoolGroup: SidebarItemType = {
    path: RoutePath.dance_school,
    Icon: Schedule,
    text: 'Школа танцев',
    iconColor: 'stroke',
    children: [
        { path: RoutePath.schedule, Icon: Schedule, text: 'Расписание', iconColor: 'stroke' },
        { path: RoutePath.clients, Icon: Clients, text: 'Ученики' },
        { path: RoutePath.choreographers, Icon: Choreographers, text: 'Хореографы', iconColor: 'stroke' },
        { path: RoutePath.dance_groups, Icon: Students, text: 'Группы', iconColor: 'stroke' },
        { path: RoutePath.dance_styles, Icon: Schedule, text: 'Стили', iconColor: 'stroke' },
    ],
};

const ticketingGroup: SidebarItemType = {
    path: RoutePath.ticketing_events,
    Icon: Transactions,
    text: 'Билеты',
    children: [
        { path: RoutePath.ticketing_events, Icon: Schedule, text: 'События', iconColor: 'stroke' },
        { path: RoutePath.ticketing_venues, Icon: Company, text: 'Залы', iconColor: 'stroke' },
        { path: RoutePath.ticketing_orders, Icon: Euro, text: 'Заказы', iconColor: 'stroke' },
        { path: RoutePath.ticketing_check_in, Icon: Students, text: 'Вход', iconColor: 'stroke' },
        { path: RoutePath.ticketing_attention, Icon: Bell, text: 'Требуют внимания', iconColor: 'stroke', badge: 'ticketingAttention' },
    ],
};

export const getSidebarItems = createSelector(
    getUserAuthData,
    (userData) => {
        const isAdmin = userData?.role === RoleKey.ADMIN;
        const sidebarItemsList: SidebarItemType[] = [
            { path: RoutePath.main, Icon: Main, text: 'Главная' },
        ];

        if (isAdmin) {
            sidebarItemsList.push(
                { path: RoutePath.transactions, Icon: Euro, text: 'Транзакции', iconColor: 'stroke' },
                { path: RoutePath.email, Icon: Mail, text: 'Почта' },
                { path: RoutePath.knowledge_base, Icon: ContentHub, text: 'База знаний', iconColor: 'stroke' },
            );
        }

        sidebarItemsList.push(
            danceSchoolGroup,
            {
                path: RoutePath.company,
                Icon: Company,
                text: 'Компания',
                iconColor: 'stroke',
                children: [
                    { path: RoutePath.mollie, Icon: Wallet, text: 'Mollie', iconColor: 'stroke' },
                    { path: RoutePath.organization_brands, Icon: Company, text: 'Организация и бренды', iconColor: 'stroke' },
                    { path: RoutePath.branches, Icon: Company, text: 'Филиалы', iconColor: 'stroke' },
                    { path: RoutePath.invoices, Icon: Transactions, text: 'Инвойсы' },
                    { path: RoutePath.payment_reminders, Icon: Mail, text: 'Напоминания об оплате' },
                    // Admin-only: the API behind this page rejects every other role.
                    ...(isAdmin ? [{ path: RoutePath.notifications, Icon: Bell, text: 'Уведомления', iconColor: 'stroke' as const }] : []),
                ],
            },
            ticketingGroup,
            { path: RoutePath.content_hub, Icon: ContentHub, text: 'Контент-хаб', iconColor: 'stroke' },
            { path: RoutePath.crm_settings, Icon: CrmSettings, text: 'Настройки CRM', iconColor: 'stroke' },
        );

        return sidebarItemsList;
    }
);
