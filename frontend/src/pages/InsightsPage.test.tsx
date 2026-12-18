import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../api/client';
import { api } from '../api/endpoints';
import { FiltersProvider } from '../context/FiltersContext';
import { demoMeta, insightsFixture } from '../test/fixtures';
import { InsightsPage } from './InsightsPage';

function renderInsights() {
  return render(
    <FiltersProvider meta={demoMeta}>
      <InsightsPage />
    </FiltersProvider>,
  );
}

describe('InsightsPage', () => {
  it('states the methodology and renders rule-based findings with their rules', async () => {
    const spy = vi.spyOn(api, 'getInsights').mockResolvedValue(insightsFixture);
    renderInsights();

    expect(await screen.findByText('Net revenue grew 21.7% versus the prior period')).toBeInTheDocument();
    expect(spy.mock.calls[0][0]).toEqual({ start: '2025-10-03', end: '2025-12-31' });
    expect(screen.getByText('Deterministic analysis — not AI')).toBeInTheDocument();
    expect(
      screen.getByText(/NEXUS does not use machine learning, language models or generative AI/),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Emit positive when revenue delta_pct ≥ +10% and current revenue > 0.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Emit negative when a product with ≥ $5,000 prior revenue declines by more than 20%.')).toBeInTheDocument();
    expect(screen.getByText('Soundbar Mini declined 53.3%')).toBeInTheDocument();
    expect(screen.getByText('Findings · 2')).toBeInTheDocument();
    expect(screen.getByText('$406,296')).toBeInTheDocument();
    expect(screen.getByText('-53.3%')).toBeInTheDocument();
    // The mandatory methodology notice is visible as a status region.
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
  });

  it('renders an empty findings state with a reset action', async () => {
    const user = userEvent.setup();
    const spy = vi
      .spyOn(api, 'getInsights')
      .mockResolvedValue({
        ...insightsFixture,
        insights: [],
        counts: { positive: 0, negative: 0, warning: 0, neutral: 0 },
      });
    renderInsights();

    expect(await screen.findByText('No insights in this scope')).toBeInTheDocument();
    // First change a filter so Reset filters is enabled, then confirm reset refetches the default scope.
    await user.click(screen.getByRole('button', { name: 'Last 30 days' }));
    await waitFor(() => expect(spy.mock.calls.length).toBeGreaterThan(1));
    await user.click(screen.getAllByRole('button', { name: 'Reset filters' })[0]);
    await waitFor(() => {
      expect(spy.mock.calls.at(-1)?.[0]).toEqual({ start: '2025-10-03', end: '2025-12-31' });
    });
  });

  it('shows an error and retries', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'getInsights')
      .mockRejectedValueOnce(new ApiClientError(500, 'internal_error', 'Insight engine failed.'))
      .mockResolvedValue(insightsFixture);
    renderInsights();

    const alert = await screen.findByRole('alert');
    expect(screen.getByText('Insights unavailable')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Net revenue grew 21.7% versus the prior period')).toBeInTheDocument();
    expect(alert).not.toBeInTheDocument();
  });
});
