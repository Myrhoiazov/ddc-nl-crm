import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { configureStore } from '@reduxjs/toolkit';
import { act, render, screen, waitFor } from '@testing-library/react';
import { userReducer } from '@/entities/User';
import { $apiPrivate } from '@/shared/api/api';
import { refreshSidebarBadges } from '@/shared/lib/sidebarBadge/sidebarBadge';
import { SidebarItem } from './SidebarItem';
import { SidebarItemType } from '../../model/types/sidebar';

const MockIcon = (props: React.SVGProps<SVGSVGElement>) => <svg data-testid="icon" {...props} />;

const item: SidebarItemType = {
    path: '/clients',
    text: 'Clients',
    Icon: MockIcon,
};

function renderItem(itemOverrides: Partial<SidebarItemType> = {}, options: { authed?: boolean; route?: string } = {}) {
    const { authed = true, route = '/' } = options;
    const store = configureStore({
        reducer: { user: userReducer },
        preloadedState: {
            user: {
                _inited: true,
                authData: authed ? { id: '1', username: 'denis', email: 'd@example.com', role: 'ADMIN' as never } : undefined,
            },
        },
    });

    return render(
        <Provider store={store}>
            <MemoryRouter initialEntries={[route]}>
                <SidebarItem item={{ ...item, ...itemOverrides }} collapsed={false} />
            </MemoryRouter>
        </Provider>,
    );
}

test('renders the link text and icon', () => {
    renderItem();
    expect(screen.getByText('Clients')).toBeInTheDocument();
    expect(screen.getByTestId('icon')).toBeInTheDocument();
});

test('links to the item path', () => {
    renderItem();
    expect(screen.getByText('Clients').closest('a')).toHaveAttribute('href', '/clients');
});

test('renders nothing when authOnly and there is no authenticated user', () => {
    const { container } = renderItem({ authOnly: true }, { authed: false });
    expect(container).toBeEmptyDOMElement();
});

test('renders when authOnly and the user is authenticated', () => {
    renderItem({ authOnly: true }, { authed: true });
    expect(screen.getByText('Clients')).toBeInTheDocument();
});

test('marks itself active when the current path matches', () => {
    renderItem({}, { route: '/clients' });
    expect(screen.getByText('Clients').closest('a')).toHaveClass('active');
});

test('marks itself active for a nested path', () => {
    renderItem({}, { route: '/clients/5' });
    expect(screen.getByText('Clients').closest('a')).toHaveClass('active');
});

test('does not mark itself active for an unrelated path', () => {
    renderItem({}, { route: '/transactions' });
    expect(screen.getByText('Clients').closest('a')).not.toHaveClass('active');
});

// The icon colour must come from the sidebar's own classes: the shared Icon's class names
// are hashed in the production build, so they cannot be targeted from here.
test('colours a fill icon through its own modifier class', () => {
    renderItem();
    expect(screen.getByTestId('icon')).toHaveClass('icon', 'iconFill');
    expect(screen.getByTestId('icon')).not.toHaveClass('iconStroke');
});

test('colours a stroke icon through its own modifier class', () => {
    renderItem({ iconColor: 'stroke' });
    expect(screen.getByTestId('icon')).toHaveClass('icon', 'iconStroke');
    expect(screen.getByTestId('icon')).not.toHaveClass('iconFill');
});

test('shows how many things wait for a decision next to an item with a counter', async () => {
    const getSpy = jest.spyOn($apiPrivate, 'get').mockResolvedValue({ data: { count: 3 } });
    renderItem({ badge: 'ticketingAttention' });

    expect(await screen.findByText('3')).toBeInTheDocument();
    expect(getSpy).toHaveBeenCalledWith('/ticketing/admin/attention/count');
    getSpy.mockRestore();
});

test('shows no counter when nothing waits or the count cannot be loaded', async () => {
    const getSpy = jest.spyOn($apiPrivate, 'get').mockRejectedValue(new Error('offline'));
    renderItem({ badge: 'ticketingAttention' });

    await waitFor(() => expect(getSpy).toHaveBeenCalled());
    expect(screen.queryByLabelText(/Ждут решения/)).not.toBeInTheDocument();
    getSpy.mockRestore();
});

test('the counter is read again when a page says something was resolved', async () => {
    const getSpy = jest.spyOn($apiPrivate, 'get').mockResolvedValueOnce({ data: { count: 2 } }).mockResolvedValueOnce({ data: { count: 1 } });
    renderItem({ badge: 'ticketingAttention' });
    expect(await screen.findByText('2')).toBeInTheDocument();

    act(() => refreshSidebarBadges());

    expect(await screen.findByText('1')).toBeInTheDocument();
    expect(getSpy).toHaveBeenCalledTimes(2);
    getSpy.mockRestore();
});
