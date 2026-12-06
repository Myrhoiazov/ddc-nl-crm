import React from "react";


// Счётчик рядом с пунктом меню; число приходит с сервера, см. useSidebarBadge.
export type SidebarBadge = 'ticketingAttention';

export interface SidebarItemType {
    path: string;
    text: string;
    Icon: React.FC<React.SVGProps<SVGSVGElement>>;
    authOnly?: boolean;
    iconColor?: 'fill' | 'stroke';
    badge?: SidebarBadge;
    children?: SidebarItemType[];
}
