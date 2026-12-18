import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../api/client';
import { api } from '../api/endpoints';
import { FiltersProvider } from '../context/FiltersContext';
import { demoMeta, overviewFixture } from '../test/fixtures';
import { OverviewPage } from './OverviewPage';

function renderOverview() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route
          path="/"
          element={
            <FiltersProvider meta={demoMeta}>
              <OverviewPage />
            </FiltersProvider>
          }
        />
        <Route path="/products" element={<div>Products destination</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('OverviewPage', () => {
  it('shows a loading state, then renders API figures and default filters', async () => {
    let resolve!: (value: typeof overviewFixture) => void;
    const pending = new Promise<typeof overviewFixture>((res) => {
      resolve = res;
    });
    const getOverview = vi.spyOn(api, 'getOverview').mockReturnValue(pending);
    renderOverview();

    expect(screen.getByText('Loading overview')).toBeInTheDocument();
    expect(getOverview).toHaveBeenCalledTimes(1);
    expect(getOverview.mock.calls[0][0]).toEqual({ start: '2025-10-03', end: '2025-12-31' });

    resolve(overviewFixture);
    expect(await screen.findByText('$406,296')).toBeInTheDocument();
    expect(screen.getByText('$862')).toBeInTheDocument();
    expect(screen.getByText('.62')).toBeInTheDocument();
    expect(screen.getByText(/\$333,977/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Last 90 days' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Start date')).toHaveValue('2025-10-03');
    expect(screen.getByLabelText('End date')).toHaveValue('2025-12-31');
    expect(screen.getAllByText(/Oct 3 – Dec 31, 2025/).length).toBeGreaterThan(0);
    expect(screen.getByRole('img', { name: /Revenue over time from Oct 3 – Dec 31, 2025/ })).toBeInTheDocument();
  });

  it('refetches when the preset changes and cross-filters from the category ledger', async () => {
    const user = userEvent.setup();
    const getOverview = vi.spyOn(api, 'getOverview').mockResolvedValue(overviewFixture);
    renderOverview();
    await screen.findByText('$406,296');

    await user.click(screen.getByRole('button', { name: 'Last 30 days' }));
    await waitFor(() => {
      const last = getOverview.mock.calls.at(-1)?.[0];
      expect(last).toEqual({ start: '2025-12-02', end: '2025-12-31' });
    });
    expect(screen.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Start date')).toHaveValue('2025-12-02');
    expect(screen.getByRole('button', { name: 'Reset filters' })).toBeEnabled();

    const ledger = screen.getByRole('list', { name: 'Revenue by category' });
    await user.click(within(ledger).getByRole('button', { name: /Computers/ }));
    await waitFor(() => {
      expect(getOverview.mock.calls.at(-1)?.[0]).toEqual({
        start: '2025-12-02',
        end: '2025-12-31',
        category: 'Computers',
      });
    });
    expect(within(ledger).getByRole('button', { name: /Computers/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Filtered')).toBeInTheDocument();

    await user.click(within(ledger).getByRole('button', { name: /Computers/ }));
    await waitFor(() => {
      expect(getOverview.mock.calls.at(-1)?.[0]).toEqual({ start: '2025-12-02', end: '2025-12-31' });
    });
    expect(screen.queryByText('Filtered')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reset filters' }));
    await waitFor(() => {
      expect(getOverview.mock.calls.at(-1)?.[0]).toEqual({ start: '2025-10-03', end: '2025-12-31' });
    });
  });

  it('switches the trend metric and comparison toggle', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'getOverview').mockResolvedValue(overviewFixture);
    renderOverview();
    await screen.findByText('$406,296');

    const metricGroup = screen.getByRole('group', { name: 'Trend metric' });
    await user.click(within(metricGroup).getByRole('button', { name: 'Orders' }));
    expect(screen.getByRole('img', { name: /Orders over time from Oct 3 – Dec 31, 2025/ })).toBeInTheDocument();
    await user.click(within(metricGroup).getByRole('button', { name: 'AOV' }));
    expect(screen.getByRole('img', { name: /Avg order value over time/ })).toBeInTheDocument();

    const toggle = screen.getByRole('button', { name: 'vs prior' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
  });

  it('opens a top product in the Products view', async () => {
    const user = userEvent.setup();
    const getOverview = vi.spyOn(api, 'getOverview').mockResolvedValue(overviewFixture);
    renderOverview();
    await screen.findByText('$406,296');

    await user.click(screen.getByRole('button', { name: /Slate 16 Creator/ }));
    expect(await screen.findByText('Products destination')).toBeInTheDocument();
    expect(getOverview).toHaveBeenCalled();
  });

  it('applies a category filter chosen in the FilterBar', async () => {
    const user = userEvent.setup();
    const getOverview = vi.spyOn(api, 'getOverview').mockResolvedValue(overviewFixture);
    renderOverview();
    await screen.findByText('$406,296');

    await user.selectOptions(screen.getByLabelText('Category filter'), 'Audio');
    await waitFor(() => {
      expect(getOverview.mock.calls.at(-1)?.[0]).toEqual({
        start: '2025-10-03',
        end: '2025-12-31',
        category: 'Audio',
      });
    });
    expect(screen.getByText('Category: Audio')).toBeInTheDocument();

    const productSelect = screen.getByLabelText('Product filter');
    expect(within(productSelect).queryByRole('option', { name: 'Slate 16 Creator' })).not.toBeInTheDocument();
    expect(within(productSelect).getByRole('option', { name: 'Earbuds Pro' })).toBeInTheDocument();
  });

  it('renders an empty state when the scope has no records', async () => {
    const user = userEvent.setup();
    const getOverview = vi.spyOn(api, 'getOverview').mockResolvedValue({
      ...overviewFixture,
      record_count: 0,
      top_products: [],
      recent_transactions: [],
      revenue_by_category: [],
    });
    renderOverview();

    expect(await screen.findByText('No sales in this scope')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    const resetButtons = screen.getAllByRole('button', { name: 'Reset filters' });
    const actionButton = resetButtons.find((button) => !(button as HTMLButtonElement).disabled);
    expect(actionButton).toBeDefined();
    const callsBefore = getOverview.mock.calls.length;
    await user.click(actionButton as HTMLElement);
    expect(getOverview.mock.calls.length).toBe(callsBefore);
  });

  it('shows an error state and recovers on retry', async () => {
    const user = userEvent.setup();
    const getOverview = vi
      .spyOn(api, 'getOverview')
      .mockRejectedValueOnce(new ApiClientError(500, 'internal_error', 'Database unavailable.'))
      .mockResolvedValue(overviewFixture);
    renderOverview();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Overview unavailable')).toBeInTheDocument();
    expect(within(alert).getByText('Database unavailable.')).toBeInTheDocument();

    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('$406,296')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(getOverview).toHaveBeenCalledTimes(2);
  });

  it('updates the date inputs for a custom range and clamps them', async () => {
    const getOverview = vi.spyOn(api, 'getOverview').mockResolvedValue(overviewFixture);
    renderOverview();
    await screen.findByText('$406,296');

    const startInput = screen.getByLabelText('Start date');
    fireEvent.change(startInput, { target: { value: '2025-11-01' } });
    await waitFor(() => {
      expect(getOverview.mock.calls.at(-1)?.[0]).toEqual({ start: '2025-11-01', end: '2025-12-31' });
    });
    expect(screen.getByText('Custom')).toBeInTheDocument();
    expect(screen.getByText('61 days')).toBeInTheDocument();

    fireEvent.change(startInput, { target: { value: '2030-01-01' } });
    await waitFor(() => {
      expect(getOverview.mock.calls.at(-1)?.[0]).toEqual({ start: '2025-12-31', end: '2025-12-31' });
    });
    expect(screen.getByText('1 day')).toBeInTheDocument();
  });
});
