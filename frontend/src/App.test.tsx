import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { ApiClientError } from './api/client';
import { api } from './api/endpoints';
import {
  demoMeta,
  demoQualityFixture,
  insightsFixture,
  overviewFixture,
} from './test/fixtures';

afterEach(() => {
  window.history.pushState({}, '', '/');
});

describe('App shell & routing', () => {
  it('renders semantic navigation, skip link, dataset chips and a dismissible mobile drawer', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/quality');
    vi.spyOn(api, 'getDataset').mockResolvedValue(demoMeta);
    vi.spyOn(api, 'getQuality').mockResolvedValue(demoQualityFixture);
    render(<App />);

    expect(await screen.findByText('Every record passed validation.')).toBeInTheDocument();

    const skipLink = screen.getByRole('link', { name: 'Skip to content' });
    expect(skipLink).toHaveAttribute('href', '#main');
    expect(document.getElementById('main')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'NEXUS home' })).toBeInTheDocument();

    const primary = screen.getByRole('navigation', { name: 'Primary' });
    const navLabels = within(primary)
      .getAllByRole('link')
      .map((link) => link.textContent?.replace(/^\d+/, '').trim());
    expect(navLabels).toEqual([
      'Overview',
      'Sales Analytics',
      'Products',
      'Data Quality',
      'Business Insights',
      'Data Explorer',
      'Data Import',
    ]);
    expect(within(primary).getByRole('link', { name: /Data Quality/ })).toHaveAttribute('aria-current', 'page');

    expect(screen.getByRole('link', { name: /100\.0/ })).toHaveTextContent('Excellent');
    expect(screen.getByRole('link', { name: /Demo data/ })).toHaveAttribute('href', '/import');
    await waitFor(() => expect(document.title).toBe('Data Quality · NEXUS'));

    const openButton = screen.getByRole('button', { name: 'Open navigation' });
    expect(screen.queryByRole('dialog', { name: 'Navigation' })).not.toBeInTheDocument();
    await user.click(openButton);
    const dialog = screen.getByRole('dialog', { name: 'Navigation' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Close navigation' })).toHaveFocus(),
    );
    expect(document.body.style.overflow).toBe('hidden');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Navigation' })).not.toBeInTheDocument();
    await waitFor(() => expect(openButton).toHaveFocus());
    expect(document.body.style.overflow).toBe('');
  });

  it('navigates between views from the sidebar and keeps the URL and title in sync', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/');
    vi.spyOn(api, 'getDataset').mockResolvedValue(demoMeta);
    vi.spyOn(api, 'getOverview').mockResolvedValue(overviewFixture);
    vi.spyOn(api, 'getInsights').mockResolvedValue(insightsFixture);
    render(<App />);

    expect(await screen.findByText('$406,296')).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Overview · NEXUS'));

    const primary = screen.getByRole('navigation', { name: 'Primary' });
    await user.click(within(primary).getByRole('link', { name: /Business Insights/ }));

    expect(await screen.findByRole('heading', { name: 'Business Insights' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/insights');
    expect(within(primary).getByRole('link', { name: /Business Insights/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Net revenue grew 21.7% versus the prior period')).toBeInTheDocument();
    expect(await screen.findByText('Deterministic analysis — not AI')).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Business Insights · NEXUS'));
  });

  it('shows a dataset connection error and recovers after retry', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/');
    const getDataset = vi
      .spyOn(api, 'getDataset')
      .mockRejectedValueOnce(
        new ApiClientError(
          0,
          'network_error',
          'Cannot reach the NEXUS API at http://localhost:8000. Check that the backend is running and that VITE_API_BASE_URL is correct.',
        ),
      )
      .mockResolvedValue(demoMeta);
    vi.spyOn(api, 'getOverview').mockResolvedValue(overviewFixture);
    render(<App />);

    expect(await screen.findByText('Cannot reach the NEXUS API')).toBeInTheDocument();
    expect(screen.getByText('API offline')).toBeInTheDocument();
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText(/Cannot reach the NEXUS API at http:\/\/localhost:8000/)).toBeInTheDocument();

    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('$406,296')).toBeInTheDocument();
    expect(getDataset).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('API offline')).not.toBeInTheDocument();
  });

  it('renders a 404 view for unknown routes', async () => {
    window.history.pushState({}, '', '/does-not-exist');
    vi.spyOn(api, 'getDataset').mockResolvedValue(demoMeta);
    render(<App />);

    expect(await screen.findByText('This page does not exist')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Overview' })).toHaveAttribute('href', '/');
    expect(await screen.findByText('Not found')).toBeInTheDocument();
  });
});
