import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../api/client';
import { api } from '../api/endpoints';
import { FiltersProvider } from '../context/FiltersContext';
import { demoMeta, salesFixture } from '../test/fixtures';
import type { SalesResponse } from '../types/api';
import { SalesAnalyticsPage } from './SalesAnalyticsPage';

function mockSales() {
  const spy = vi.spyOn(api, 'getSales');
  spy.mockImplementation(async (params): Promise<SalesResponse> => {
    const granularity = params.granularity === 'day' || params.granularity === 'month' ? params.granularity : 'week';
    return {
      ...salesFixture,
      series: { ...salesFixture.series, granularity },
    };
  });
  return spy;
}

function renderSales() {
  return render(
    <MemoryRouter initialEntries={['/analytics']}>
      <Routes>
        <Route
          path="/analytics"
          element={
            <FiltersProvider meta={demoMeta}>
              <SalesAnalyticsPage />
            </FiltersProvider>
          }
        />
        <Route path="/products" element={<div>Products destination</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('SalesAnalyticsPage', () => {
  it('renders KPIs, charts and derived callouts from the API payload', async () => {
    const spy = mockSales();
    renderSales();

    expect(await screen.findByText('$406,296')).toBeInTheDocument();
    expect(spy.mock.calls[0][0]).toEqual({
      start: '2025-10-03',
      end: '2025-12-31',
      granularity: 'auto',
    });
    expect(screen.getByRole('img', { name: 'Revenue over time, Oct 3 – Dec 31, 2025' })).toBeInTheDocument();
    expect(screen.getByText(/Weekly buckets · 2 buckets · prior Jul 5 – Oct 2, 2025/)).toBeInTheDocument();
    expect(
      screen.getByText('$250 – $1,000 is the most common order band: 180 orders (38.2% of orders, $90,000).'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Tue leads with $6,153.85 average revenue across 13 occurrences in the period.'),
    ).toBeInTheDocument();
    // Product ranking table lists each API product.
    expect(screen.getByTitle('Open Earbuds Pro in Products')).toBeInTheDocument();
  });

  it('refetches when granularity changes and cross-filters categories', async () => {
    const user = userEvent.setup();
    const spy = mockSales();
    renderSales();
    await screen.findByText('$406,296');

    const granularity = screen.getByRole('group', { name: 'Time granularity' });
    await user.click(within(granularity).getByRole('button', { name: 'Month' }));
    await waitFor(() => {
      expect(spy.mock.calls.at(-1)?.[0]).toEqual({
        start: '2025-10-03',
        end: '2025-12-31',
        granularity: 'month',
      });
    });
    await waitFor(() => expect(screen.getByText(/Monthly buckets · 2 buckets/)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'true');

    const ledger = screen.getByRole('list', { name: 'Revenue by category' });
    await user.click(within(ledger).getByRole('button', { name: /Audio/ }));
    await waitFor(() => {
      expect(spy.mock.calls.at(-1)?.[0]).toEqual({
        start: '2025-10-03',
        end: '2025-12-31',
        granularity: 'month',
        category: 'Audio',
      });
    });
    expect(within(ledger).getByRole('button', { name: /Audio/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens a product from the ranking table in the Products view', async () => {
    const user = userEvent.setup();
    mockSales();
    renderSales();
    await screen.findByText('$406,296');

    await user.click(screen.getByTitle('Open Slate 16 Creator in Products'));
    expect(await screen.findByText('Products destination')).toBeInTheDocument();
  });

  it('renders an empty scope state when there are no records', async () => {
    vi.spyOn(api, 'getSales').mockResolvedValue({
      ...salesFixture,
      record_count: 0,
      categories: [],
      products: [],
      distribution: [],
      weekday: [],
    });
    renderSales();
    expect(await screen.findByText('No sales in this scope')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('shows an error state and recovers on retry', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'getSales')
      .mockRejectedValueOnce(new ApiClientError(500, 'internal_error', 'Aggregation failed.'))
      .mockResolvedValue(salesFixture);
    renderSales();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Sales analytics unavailable')).toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('$406,296')).toBeInTheDocument();
  });
});
