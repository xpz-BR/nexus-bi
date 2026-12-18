import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../api/client';
import { api } from '../api/endpoints';
import { DatasetProvider } from '../context/DatasetContext';
import {
  demoActionFixture,
  demoMeta,
  demoQualityFixture,
  sampleActionFixture,
  sampleQualityFixture,
} from '../test/fixtures';
import { DataQualityPage } from './DataQualityPage';

function renderQuality() {
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>
      <DatasetProvider>{children}</DatasetProvider>
    </MemoryRouter>
  );
  return render(
    <Wrapper>
      <DataQualityPage />
    </Wrapper>,
  );
}

describe('DataQualityPage', () => {
  it('renders the clean demo report, checks and disabled actions', async () => {
    vi.spyOn(api, 'getDataset').mockResolvedValue(demoMeta);
    const getQuality = vi.spyOn(api, 'getQuality').mockResolvedValue(demoQualityFixture);
    renderQuality();

    expect(await screen.findByText('The demo dataset is clean')).toBeInTheDocument();
    expect(getQuality).toHaveBeenCalledTimes(1);
    expect(screen.getByText('100.0')).toBeInTheDocument();
    expect(screen.getByText('Excellent')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Quality score' })).toHaveAttribute('aria-valuenow', '100');
    expect(screen.getByText('Every record passed validation.')).toBeInTheDocument();
    expect(screen.getByText('Missing required value')).toBeInTheDocument();
    expect(screen.getByText('Duplicate record')).toBeInTheDocument();
    expect(screen.getByText(/Excellent ≥ 95 · Good ≥ 85 · Fair ≥ 70 · Poor < 70/)).toBeInTheDocument();
    expect(screen.getByText('sales.csv · dataset-level (not date filtered)')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Restore demo dataset' })).toBeDisabled();
    const sampleButtons = screen.getAllByRole('button', { name: 'Load validation sample' });
    expect(sampleButtons.length).toBeGreaterThanOrEqual(2);
    sampleButtons.forEach((button) => expect(button).toBeEnabled());
  });

  it('loads the validation sample, refreshes the report and filters issues by severity', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'getDataset').mockResolvedValue(demoMeta);
    const getQuality = vi
      .spyOn(api, 'getQuality')
      .mockResolvedValueOnce(demoQualityFixture)
      .mockResolvedValue(sampleQualityFixture);
    const loadSample = vi.spyOn(api, 'loadSample').mockResolvedValue(sampleActionFixture);
    renderQuality();
    await screen.findByText('The demo dataset is clean');

    await user.click(screen.getAllByRole('button', { name: 'Load validation sample' })[0]);

    await waitFor(() => expect(screen.getByText('75.8')).toBeInTheDocument());
    expect(loadSample).toHaveBeenCalledTimes(1);
    expect(getQuality).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Fair')).toBeInTheDocument();
    expect(screen.queryByText('The demo dataset is clean')).not.toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Quality score' })).toHaveAttribute('aria-valuenow', '75.8');
    expect(screen.getByText(/sales_problematic.csv · dataset-level/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Load validation sample' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Restore demo dataset' })).toBeEnabled();
    expect(screen.getByText(/40 issues across 40 records/)).toBeInTheDocument();

    const severityGroup = screen.getByRole('group', { name: 'Filter issues by severity' });
    expect(within(severityGroup).getByRole('button', { name: 'All 2' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(severityGroup).getByRole('button', { name: 'Error 35' }));
    expect(screen.getByText('Required value is missing.')).toBeInTheDocument();
    expect(screen.queryByText('Category does not match the product catalogue entry.')).not.toBeInTheDocument();
    expect(screen.getByText(/Showing 1 of 2 listed issues\./)).toBeInTheDocument();
    expect(screen.getByText(/Severity filter applies to the listed issues/)).toBeInTheDocument();

    await user.click(within(severityGroup).getByRole('button', { name: 'Warning 5' }));
    expect(screen.queryByText('Required value is missing.')).not.toBeInTheDocument();
    expect(screen.getByText('Category does not match the product catalogue entry.')).toBeInTheDocument();
    expect(screen.getByText(/Showing 1 of 2 listed issues/)).toBeInTheDocument();

    await user.click(within(severityGroup).getByRole('button', { name: 'All 2' }));
    expect(screen.getByText('Required value is missing.')).toBeInTheDocument();
    expect(screen.getByText('Category does not match the product catalogue entry.')).toBeInTheDocument();
    expect(screen.queryByText(/Severity filter applies to the listed issues/)).not.toBeInTheDocument();
  });

  it('restores the demo dataset from the sample and shows the demo notice again', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'getDataset').mockResolvedValue(sampleMetaForStart());
    const getQuality = vi
      .spyOn(api, 'getQuality')
      .mockResolvedValueOnce(sampleQualityFixture)
      .mockResolvedValue(demoQualityFixture);
    const resetDataset = vi.spyOn(api, 'resetDataset').mockResolvedValue(demoActionFixture);
    renderQuality();

    await screen.findByText('75.8');
    expect(screen.getByRole('button', { name: 'Load validation sample' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Restore demo dataset' }));
    await waitFor(() => expect(resetDataset).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('The demo dataset is clean')).toBeInTheDocument();
    expect(getQuality).toHaveBeenCalledTimes(2);
    expect(screen.getByText('100.0')).toBeInTheDocument();
  });

  it('shows an error state and retries the quality report', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'getDataset').mockResolvedValue(demoMeta);
    vi.spyOn(api, 'getQuality')
      .mockRejectedValueOnce(new ApiClientError(500, 'internal_error', 'Quality scan failed.'))
      .mockResolvedValue(demoQualityFixture);
    renderQuality();

    expect(await screen.findByText('Quality report unavailable')).toBeInTheDocument();
    expect(screen.getByText('Quality scan failed.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('100.0')).toBeInTheDocument();
  });

  it('surfaces a dataset-level quality query failure in the page error state', async () => {
    vi.spyOn(api, 'getDataset').mockResolvedValue(demoMeta);
    vi.spyOn(api, 'getQuality').mockRejectedValue(new ApiClientError(500, 'internal_error', 'Boom.'));
    renderQuality();
    expect(await screen.findByText('Quality report unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

function sampleMetaForStart() {
  return {
    ...demoMeta,
    source: 'validation_sample' as const,
    label: 'Validation sample (deliberate defects)',
    filename: 'sales_problematic.csv',
    row_count: 155,
    quality_score: 75.8,
    date_min: '2025-01-01',
    date_max: '2025-01-29',
  };
}
