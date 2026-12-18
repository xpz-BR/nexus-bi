import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../api/client';
import { api } from '../api/endpoints';
import { FiltersProvider } from '../context/FiltersContext';
import { demoMeta, transactionsFixture } from '../test/fixtures';
import type { TransactionsResponse } from '../types/api';
import { ExplorerPage } from './ExplorerPage';

type TxParams = Parameters<typeof api.getTransactions>[0];

function mockTransactions(override?: (params: TxParams) => Partial<TransactionsResponse> | null) {
  const spy = vi.spyOn(api, 'getTransactions');
  spy.mockImplementation(async (params): Promise<TransactionsResponse> => {
    const page = params.page ?? 1;
    const pageSize = params.page_size ?? 25;
    const base: TransactionsResponse = {
      ...transactionsFixture,
      page,
      page_size: pageSize,
      sort: params.sort ?? 'order_date',
      order: params.order ?? 'desc',
      total_pages: Math.ceil(transactionsFixture.total / pageSize),
    };
    const change = override?.(params);
    return change ? { ...base, ...change } : base;
  });
  return spy;
}

function renderExplorer() {
  return render(
    <FiltersProvider meta={demoMeta}>
      <ExplorerPage />
    </FiltersProvider>,
  );
}

describe('ExplorerPage', () => {
  it('requests the default page and renders rows with status badges', async () => {
    const spy = mockTransactions();
    renderExplorer();

    expect(await screen.findByRole('table', { name: 'Transactions ledger' })).toBeInTheDocument();
    expect(spy.mock.calls[0][0]).toEqual({
      start: '2025-10-03',
      end: '2025-12-31',
      search: '',
      status: 'all',
      segment: '',
      region: '',
      channel: '',
      sort: 'order_date',
      order: 'desc',
      page: 1,
      page_size: 25,
    });
    expect(screen.getAllByText('1–25 of 60 records').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Slate 16 Creator').length).toBeGreaterThan(0);
    expect(screen.getAllByText('1 issue').length).toBeGreaterThan(0);
    expect(screen.getByRole('columnheader', { name: 'Date' })).toHaveAttribute('aria-sort', 'descending');
  });

  it('debounces search and signals while searching', async () => {
    const spy = mockTransactions();
    renderExplorer();
    await screen.findByRole('table', { name: 'Transactions ledger' });

    const input = screen.getByLabelText('Search');
    fireEvent.change(input, { target: { value: 'slate' } });
    expect(screen.getByText('Searching…')).toBeInTheDocument();
    const callsBefore = spy.mock.calls.length;

    await waitFor(
      () => {
        expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ search: 'slate', page: 1 });
      },
      { timeout: 1500 },
    );
    expect(spy.mock.calls.length).toBe(callsBefore + 1);
    await waitFor(() => expect(screen.queryByText('Searching…')).not.toBeInTheDocument());
  });

  it('applies local filters, keeps them out of the toolbar once cleared, and sorts server-side', async () => {
    const user = userEvent.setup();
    const spy = mockTransactions();
    renderExplorer();
    await screen.findByRole('table', { name: 'Transactions ledger' });

    const statusGroup = screen.getByRole('group', { name: 'Record status filter' });
    await user.click(within(statusGroup).getByRole('button', { name: 'Error' }));
    await waitFor(() => expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ status: 'error', page: 1 }));

    await user.selectOptions(screen.getByLabelText('Segment'), 'Enterprise');
    await waitFor(() => expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ segment: 'Enterprise' }));
    await user.selectOptions(screen.getByLabelText('Region'), 'Europe');
    await waitFor(() => expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ region: 'Europe' }));
    await user.selectOptions(screen.getByLabelText('Channel'), 'Direct Sales');
    await waitFor(() => expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ channel: 'Direct Sales' }));

    const revenueHeader = screen.getByRole('columnheader', { name: 'Revenue' });
    await user.click(within(revenueHeader).getByRole('button', { name: 'Revenue' }));
    await waitFor(() => expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ sort: 'revenue', order: 'desc' }));
    await waitFor(() =>
      expect(screen.getByRole('columnheader', { name: 'Revenue' })).toHaveAttribute('aria-sort', 'descending'),
    );
    await user.click(
      within(screen.getByRole('columnheader', { name: 'Revenue' })).getByRole('button', { name: 'Revenue' }),
    );
    await waitFor(() => expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ sort: 'revenue', order: 'asc' }));
    await waitFor(() =>
      expect(screen.getByRole('columnheader', { name: 'Revenue' })).toHaveAttribute('aria-sort', 'ascending'),
    );

    await user.click(screen.getByRole('button', { name: 'Clear local filters' }));
    await waitFor(() =>
      expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({
        search: '',
        status: 'all',
        segment: '',
        region: '',
        channel: '',
        page: 1,
      }),
    );
    expect(screen.getByRole('button', { name: 'Clear local filters' })).toBeDisabled();
  });

  it('paginates, changes page size and resets to page 1 when filters change', async () => {
    const user = userEvent.setup();
    const spy = mockTransactions();
    renderExplorer();
    await screen.findByRole('table', { name: 'Transactions ledger' });

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ page: 2, page_size: 25 }));
    expect((await screen.findAllByText('26–50 of 60 records')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page');

    await user.selectOptions(screen.getByLabelText('Rows per page'), '50');
    await waitFor(() => expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ page: 1, page_size: 50 }));
    expect(await screen.findByRole('button', { name: 'Page 2' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Page 2' }));
    await waitFor(() => expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ page: 2, page_size: 50 }));

    const statusGroup = screen.getByRole('group', { name: 'Record status filter' });
    await user.click(within(statusGroup).getByRole('button', { name: 'Warning' }));
    await waitFor(() => {
      expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ status: 'warning', page: 1, page_size: 50 });
    });
  });

  it('expands row details and shows validation issues', async () => {
    const user = userEvent.setup();
    mockTransactions();
    renderExplorer();
    await screen.findByRole('table', { name: 'Transactions ledger' });

    const row12Button = screen.getByRole('button', { name: 'Show details for row 12' });
    expect(row12Button).toHaveAttribute('aria-expanded', 'false');
    await user.click(row12Button);
    expect(row12Button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByText('No validation issues on this row.').length).toBeGreaterThan(0);
    expect(screen.getByText('Row 12 details · valid')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show details for row 14' }));
    expect(screen.getAllByText('Validation issues (1)').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Category does not match the product catalogue entry.').length).toBeGreaterThan(0);
    expect(screen.getAllByText('inconsistent_category · category').length).toBeGreaterThan(0);
  });

  it('shows a local no-match state and recovers when local filters are cleared', async () => {
    const user = userEvent.setup();
    const spy = mockTransactions((params) =>
      params.search === 'zzzz' ? { items: [], total: 0, total_pages: 0, scope_total: 78 } : null,
    );
    renderExplorer();
    await screen.findByRole('table', { name: 'Transactions ledger' });

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'zzzz' } });
    expect(await screen.findByText('No transactions match these filters', {}, { timeout: 1500 })).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Transactions ledger' })).not.toBeInTheDocument();

    const clearButtons = screen.getAllByRole('button', { name: 'Clear local filters' });
    await user.click(clearButtons[clearButtons.length - 1]);
    await waitFor(() => expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ search: '' }));
    expect(await screen.findByRole('table', { name: 'Transactions ledger' })).toBeInTheDocument();
  });

  it('distinguishes an empty scope from a filter with no matches', async () => {
    mockTransactions(() => ({ items: [], total: 0, total_pages: 0, scope_total: 0 }));
    renderExplorer();

    expect(await screen.findByText('No transactions in this period')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset global filters' })).toBeInTheDocument();
  });

  it('shows an error state and retries', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'getTransactions')
      .mockRejectedValueOnce(new ApiClientError(500, 'internal_error', 'Ledger unavailable.'))
      .mockResolvedValue(transactionsFixture);
    renderExplorer();

    expect(await screen.findByText('Transactions unavailable')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('table', { name: 'Transactions ledger' })).toBeInTheDocument();
  });
});
