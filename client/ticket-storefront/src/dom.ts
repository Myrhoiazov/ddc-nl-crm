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

export const replaceContent = (container: HTMLElement, ...children: Node[]) => {
    container.replaceChildren(...children);
};
