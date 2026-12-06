import { ApiError } from '../api';
import type { ScreenContext } from '../context';
import { h, replaceContent } from '../dom';
import type { Messages } from '../i18n';

// Общие состояния экрана: загрузка и отказ с понятным покупателю текстом.

export interface FailureText {
    title: string;
    text: string;
    canRetry: boolean;
}

const HTTP_NOT_FOUND = 404;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_UNAVAILABLE = 503;

export type MissingText = Pick<FailureText, 'title' | 'text'>;

const failureByStatus = (messages: Messages, missing: MissingText): Record<number, FailureText> => ({
    [HTTP_NOT_FOUND]: { ...missing, canRetry: false },
    [HTTP_TOO_MANY_REQUESTS]: { title: messages.errorTitle, text: messages.errorBusy, canRetry: true },
    [HTTP_UNAVAILABLE]: { title: messages.salesUnavailableTitle, text: messages.salesUnavailableText, canRetry: true },
});

export const describeFailure = (error: unknown, messages: Messages, missing?: MissingText): FailureText => {
    const notFound = missing ?? { title: messages.eventMissingTitle, text: messages.eventMissingText };
    const known = error instanceof ApiError ? failureByStatus(messages, notFound)[error.status] : undefined;
    return known ?? { title: messages.errorTitle, text: messages.errorNetwork, canRetry: true };
};

export const renderLoading = (container: HTMLElement, context: ScreenContext) => {
    replaceContent(container, h('p', { class: 'state state--loading', attrs: { role: 'status' } }, context.messages.loading));
};

export const renderFailure = (container: HTMLElement, context: ScreenContext, failure: FailureText, retry: () => void) => {
    const retryButton = failure.canRetry
        && h('button', { class: 'button button--primary', attrs: { type: 'button' }, onClick: retry }, context.messages.retry);
    replaceContent(container, h(
        'section',
        { class: 'state state--failure', attrs: { role: 'alert' } },
        h('h1', {}, failure.title),
        h('p', {}, failure.text),
        retryButton,
    ));
    context.onShown(container);
};
