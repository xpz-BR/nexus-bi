import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../api/client';
import { api } from '../api/endpoints';
import { FiltersProvider } from '../context/FiltersContext';
import { demoMeta, productsFixture } from '../test/fixtures';
import type { ProductsResponse } from '../types/api';
import { ProductsPage } from './ProductsPage';

function mockProducts(): ReturnType<typeof vi.spyOn> {
  const spy = vi.spyOn(api, 'getProducts');
  const impl = async (params: Parameters<typeof api.getProducts>[0]): Promise<ProductsResponse> => ({
    ...productsFixture,
    sort: params.sort ?? 'revenue',
    order: params.order ?? 'desc',
  });
  spy.mockImplementation(impl);
  return spy;
}

function renderProducts() {
  return render(
    <FiltersProvider meta={demoMeta}>
      <ProductsPage />
    </FiltersProvider>,
  );
}

describe('ProductsPage', () => {
  it('renders the product table, totals and active sort state', async () => {
    const spy = mockProducts();
    renderProducts();

    expect(screen.getByText('Loading records')).toBeInTheDocument();
    expect((await screen.findAllByText('$190,000')).length).toBeGreaterThan(0);
    expect(spy).toHaveBeenCalledWith(
      { start: '2025-10-03', end: '2025-12-31', sort: 'revenue', order: 'desc' },
      expect.any(AbortSignal),
    );
    expect(screen.getByText(/Sorted by revenue · descending/)).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Revenue' })).toHaveAttribute('aria-sort', 'descending');
    expect(screen.getByRole('columnheader', { name: 'Product' })).toHaveAttribute('aria-sort', 'none');
    expect(screen.getAllByText('$100,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('No prior baseline').length).toBeGreaterThan(0);
    expect(screen.getByText('Totals · 3 products')).toBeInTheDocument();
  });

  it('sorts by a new column with its default direction and toggles on repeat click', async () => {
    const user = userEvent.setup();
    const spy = mockProducts();
    renderProducts();
    await screen.findAllByText('$190,000');

    const productHeader = screen.getByRole('columnheader', { name: 'Product' });
    await user.click(within(productHeader).getByRole('button', { name: 'Product' }));
    await waitFor(() => {
      expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ sort: 'name', order: 'asc' });
    });
    await waitFor(() => {
      expect(screen.getByRole('columnheader', { name: 'Product' })).toHaveAttribute('aria-sort', 'ascending');
    });
    expect(screen.getByRole('columnheader', { name: 'Revenue' })).toHaveAttribute('aria-sort', 'none');

    await user.click(within(screen.getByRole('columnheader', { name: 'Product' })).getByRole('button', { name: 'Product' }));
    await waitFor(() => {
      expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ sort: 'name', order: 'desc' });
    });
    await waitFor(() => {
      expect(screen.getByRole('columnheader', { name: 'Product' })).toHaveAttribute('aria-sort', 'descending');
    });

    await user.click(within(screen.getByRole('columnheader', { name: 'Growth' })).getByRole('button', { name: 'Growth' }));
    await waitFor(() => {
      expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ sort: 'growth', order: 'desc' });
    });
  });

  it('filters the workspace by product when a product name is selected and clears on second click', async () => {
    const user = userEvent.setup();
    const spy = mockProducts();
    renderProducts();
    await screen.findAllByText('$190,000');

    const productButtons = screen.getAllByRole('button', { name: 'Slate 16 Creator' });
    await user.click(productButtons[0]);
    await waitFor(() => {
      expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ product: 'P-1001' });
    });
    expect(screen.getByLabelText('Product filter')).toHaveValue('P-1001');
    expect(screen.getAllByRole('button', { name: 'Slate 16 Creator' })[0]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Product: Slate 16 Creator')).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Slate 16 Creator' })[0]);
    await waitFor(() => {
      expect(spy.mock.calls.at(-1)?.[0].product).toBeUndefined();
    });
    expect(screen.getByLabelText('Product filter')).toHaveValue('');
  });

  it('supports mobile sort controls', async () => {
    const user = userEvent.setup();
    const spy = mockProducts();
    renderProducts();
    await screen.findAllByText('$190,000');

    await user.selectOptions(screen.getByLabelText('Sort by'), 'units');
    await waitFor(() => {
      expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ sort: 'units', order: 'desc' });
    });

    const direction = await screen.findByRole('button', {
      name: 'Toggle sort direction, currently descending',
    });
    await user.click(direction);
    await waitFor(() => {
      expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ sort: 'units', order: 'asc' });
    });
    expect(screen.getByRole('button', { name: 'Toggle sort direction, currently ascending' })).toBeInTheDocument();
  });

  it('renders an empty state when no products sold in scope', async () => {
    vi.spyOn(api, 'getProducts').mockResolvedValue({
      ...productsFixture,
      rows: [],
      totals: { revenue: 0, units_sold: 0, orders: 0, product_count: 0, average_selling_price: 0 },
    });
    renderProducts();
    expect(await screen.findByText('No product sales in this scope')).toBeInTheDocument();
  });

  it('shows an error and retries', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'getProducts')
      .mockRejectedValueOnce(new ApiClientError(503, 'unavailable', 'Backend is restarting.'))
      .mockResolvedValue(productsFixture);
    renderProducts();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Products unavailable')).toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect((await screen.findAllByText('$190,000')).length).toBeGreaterThan(0);
  });
});
