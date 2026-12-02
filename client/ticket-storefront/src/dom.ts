// Разметка собирается только через DOM API: текст попадает в textContent, а не в HTML,
// поэтому данные события и сервера не могут стать разметкой.

type Child = Node | string | null | undefined | false;

export interface ElementProps {
    class?: string;
    attrs?: Record<string, string>;
    onClick?: (event: MouseEvent) => void;
}

export const h = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: ElementProps = {},
    ...children: Child[]
): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag);
    if (props.class) element.className = props.class;
    Object.entries(props.attrs ?? {}).forEach(([name, value]) => element.setAttribute(name, value));
    if (props.onClick) element.addEventListener('click', props.onClick as EventListener);
    element.append(...children.filter((child): child is Node | string => Boolean(child)));
    return element;
};

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

export const svg = <K extends keyof SVGElementTagNameMap>(
    tag: K,
    attrs: Record<string, string | number> = {},
    ...children: (Node | null)[]
): SVGElementTagNameMap[K] => {
    const element = document.createElementNS(SVG_NAMESPACE, tag);
    Object.entries(attrs).forEach(([name, value]) => element.setAttribute(name, String(value)));
    element.append(...children.filter((child): child is Node => child !== null));
    return element;
};

// Ссылка внутри витрины: обычный href для новой вкладки, а простой клик меняет экран без перезагрузки.
export const routeLink = (href: string, navigate: (url: string) => void, props: ElementProps, label: string): HTMLAnchorElement => h(
    'a',
    {
        ...props,
        attrs: { ...props.attrs, href },
        onClick: (event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
            event.preventDefault();
            navigate(href);
        },
    },
    label,
);

export const replaceContent = (container: HTMLElement, ...children: Node[]) => {
    container.replaceChildren(...children);
};
