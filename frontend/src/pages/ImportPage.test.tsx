import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../api/client';
import { api } from '../api/endpoints';
import { DatasetProvider } from '../context/DatasetContext';
import {
  blockedPreviewFixture,
  commitFixture,
  demoActionFixture,
  demoMeta,
  previewFixture,
  sampleActionFixture,
  schemaFixture,
} from '../test/fixtures';
import { ImportPage } from './ImportPage';

function mockInitialLoad() {
  vi.spyOn(api, 'getDataset').mockResolvedValue(demoMeta);
  vi.spyOn(api, 'getSchema').mockResolvedValue(schemaFixture);
}

function renderImport() {
  return render(
    <MemoryRouter>
      <DatasetProvider>
        <ImportPage />
      </DatasetProvider>
    </MemoryRouter>,
  );
}

function csvFile(name = 'sales_problematic.csv', content = 'order_id,order_date\nORD-1,2025-01-01\n') {
  return new File([content], name, { type: 'text/csv' });
}

async function uploadFile(user: ReturnType<typeof userEvent.setup>, file: File) {
  const input = screen.getByLabelText('Choose CSV file');
  await user.upload(input, file);
}

describe('ImportPage', () => {
  it('renders schema, active dataset and disables actions for the active source', async () => {
    mockInitialLoad();
    const previewImport = vi.spyOn(api, 'previewImport');
    renderImport();

    expect(await screen.findByText('order_id')).toBeInTheDocument();
    expect(screen.getByText('ORD-2025-0001')).toBeInTheDocument();
    expect(screen.getByText('Demo dataset')).toBeInTheDocument();
    expect(screen.getByText('FY 2025 demo sales')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download CSV template' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Restore demo dataset' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Load validation sample' })).toBeEnabled();
    expect(screen.getByText('Awaiting file')).toBeInTheDocument();
    expect(previewImport).not.toHaveBeenCalled();
  });

  it('rejects non-csv, empty and oversized files on the client before calling the API', async () => {
    const user = userEvent.setup({ applyAccept: false });
    mockInitialLoad();
    const previewImport = vi.spyOn(api, 'previewImport');
    renderImport();
    await screen.findByText('order_id');

    await uploadFile(user, new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    expect(screen.getByText('File not accepted')).toBeInTheDocument();
    expect(screen.getByText('“notes.txt” is not a .csv file. Export the data as CSV and try again.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Preview validation' })).not.toBeInTheDocument();

    await uploadFile(user, new File([], 'empty.csv', { type: 'text/csv' }));
    expect(screen.getByText('The selected file is empty.')).toBeInTheDocument();

    await uploadFile(user, new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.csv', { type: 'text/csv' }));
    expect(screen.getByText(/exceeds the 5 MB upload limit/)).toBeInTheDocument();
    expect(previewImport).not.toHaveBeenCalled();

    await uploadFile(user, csvFile());
    expect(screen.queryByText('File not accepted')).not.toBeInTheDocument();
    expect(screen.getByText('sales_problematic.csv')).toBeInTheDocument();
    expect(screen.getByText(/ready to validate/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preview validation' })).toBeEnabled();
    expect(previewImport).not.toHaveBeenCalled();
  });

  it('previews, commits an import and resets the uploader with a success summary', async () => {
    const user = userEvent.setup({ applyAccept: false });
    mockInitialLoad();
    const previewImport = vi.spyOn(api, 'previewImport').mockResolvedValue(previewFixture);
    const commitImport = vi.spyOn(api, 'commitImport').mockResolvedValue(commitFixture);
    renderImport();
    await screen.findByText('order_id');

    const file = csvFile('sales_problematic.csv', 'order_id,order_date\nORD-1,2025-01-01\n');
    await uploadFile(user, file);
    await user.click(screen.getByRole('button', { name: 'Preview validation' }));

    expect(await screen.findByText('Ready to import')).toBeInTheDocument();
    expect(previewImport).toHaveBeenCalledTimes(1);
    expect(previewImport.mock.calls[0][0].name).toBe('sales_problematic.csv');
    expect(screen.getByText('75.8')).toBeInTheDocument();
    expect(screen.getByText('Fair')).toBeInTheDocument();
    expect(screen.getByText('Showing 2 of 155 rows')).toBeInTheDocument();
    expect(screen.getByText('Detected issues · showing 1 of 40')).toBeInTheDocument();
    expect(commitImport).not.toHaveBeenCalled();

    const importButton = screen.getByRole('button', { name: 'Import 120 eligible records' });
    await user.click(importButton);

    await waitFor(() => expect(commitImport).toHaveBeenCalledTimes(1));
    expect(commitImport.mock.calls[0][0].name).toBe('sales_problematic.csv');
    expect(await screen.findByText('Import complete')).toBeInTheDocument();
    expect(screen.getByText('Entered analytics')).toBeInTheDocument();
    expect(screen.getByText('Excluded errors')).toBeInTheDocument();
    expect(screen.getByText('Warnings kept')).toBeInTheDocument();
    expect(screen.getByText(commitFixture.message)).toBeInTheDocument();
    expect(screen.getAllByText('Imported file').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Restore demo dataset' })).toBeEnabled();
    expect(screen.getByText('Awaiting file')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Preview validation' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Choose CSV file')).toHaveValue('');
  });

  it('blocks import when the preview reports missing columns', async () => {
    const user = userEvent.setup({ applyAccept: false });
    mockInitialLoad();
    vi.spyOn(api, 'previewImport').mockResolvedValue(blockedPreviewFixture);
    const commitImport = vi.spyOn(api, 'commitImport');
    renderImport();
    await screen.findByText('order_id');

    await uploadFile(user, csvFile('missing_columns.csv', 'order_id\nORD-1\n'));
    await user.click(screen.getByRole('button', { name: 'Preview validation' }));

    expect(await screen.findByText('Import blocked')).toBeInTheDocument();
    expect(screen.getByText('Blocking problems')).toBeInTheDocument();
    expect(screen.getByText('Missing required columns: order_date, unit_price.')).toBeInTheDocument();
    expect(screen.getByText('order_date, unit_price')).toBeInTheDocument();
    expect(screen.getByText(/Import is blocked until the schema or data problems above are resolved/)).toBeInTheDocument();
    const importButton = screen.getByRole('button', { name: /Import 0 eligible records/ });
    expect(importButton).toBeDisabled();
    expect(commitImport).not.toHaveBeenCalled();
  });

  it('shows a preview error and allows retrying the preview', async () => {
    const user = userEvent.setup({ applyAccept: false });
    mockInitialLoad();
    const previewImport = vi
      .spyOn(api, 'previewImport')
      .mockRejectedValueOnce(new ApiClientError(400, 'bad_csv', 'File is not valid UTF-8.'))
      .mockResolvedValue(previewFixture);
    renderImport();
    await screen.findByText('order_id');

    await uploadFile(user, csvFile());
    await user.click(screen.getByRole('button', { name: 'Preview validation' }));

    expect(await screen.findByText('The file could not be previewed')).toBeInTheDocument();
    expect(screen.getByText('File is not valid UTF-8.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try preview again' }));
    expect(await screen.findByText('Ready to import')).toBeInTheDocument();
    expect(previewImport).toHaveBeenCalledTimes(2);
  });

  it('loads the validation sample and restores the demo dataset from the active panel', async () => {
    const user = userEvent.setup({ applyAccept: false });
    mockInitialLoad();
    vi.spyOn(api, 'loadSample').mockResolvedValue(sampleActionFixture);
    const resetDataset = vi.spyOn(api, 'resetDataset').mockResolvedValue(demoActionFixture);
    renderImport();
    await screen.findByText('order_id');

    await user.click(screen.getByRole('button', { name: 'Load validation sample' }));
    await waitFor(() => expect(screen.getByText('Validation sample')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Load validation sample' })).toBeDisabled();
    const restore = screen.getByRole('button', { name: 'Restore demo dataset' });
    expect(restore).toBeEnabled();

    await user.click(restore);
    await waitFor(() => expect(resetDataset).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getAllByText('Demo dataset').length).toBeGreaterThan(0));
    expect(screen.getByRole('button', { name: 'Restore demo dataset' })).toBeDisabled();
  });

  it('builds the CSV template from the schema examples and triggers download', async () => {
    const user = userEvent.setup({ applyAccept: false });
    mockInitialLoad();
    const createObjectURL = vi.fn<(blob: Blob | MediaSource) => string>(() => 'blob:nexus-template');
    const revokeObjectURL = vi.fn<(url: string) => void>(() => undefined);
    const createDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const revokeDescriptor = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    });
    let downloadedAs = '';
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function capture(this: HTMLAnchorElement) {
        downloadedAs = this.download;
      });

    try {
      renderImport();
      await screen.findByText('order_id');
      await user.click(screen.getByRole('button', { name: 'Download CSV template' }));

      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:nexus-template');
      expect(downloadedAs).toBe('nexus-import-template.csv');
      const blob = createObjectURL.mock.calls[0][0] as Blob;
      expect(await blob.text()).toBe(
        'order_id,order_date,discount_pct\nORD-2025-0001,2025-01-15,5.0\n',
      );
    } finally {
      if (createDescriptor) Object.defineProperty(URL, 'createObjectURL', createDescriptor);
      if (revokeDescriptor) Object.defineProperty(URL, 'revokeObjectURL', revokeDescriptor);
    }
  });

  it('shows an alert and recovers when the schema retry succeeds', async () => {
    const user = userEvent.setup({ applyAccept: false });
    vi.spyOn(api, 'getDataset').mockResolvedValue(demoMeta);
    vi.spyOn(api, 'getSchema')
      .mockRejectedValueOnce(new ApiClientError(500, 'internal_error', 'Schema unavailable.'))
      .mockResolvedValue(schemaFixture);
    renderImport();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Schema unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download CSV template' })).toBeDisabled();
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('order_id')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download CSV template' })).toBeEnabled();
  });

  it('keeps the uploader usable when the schema request fails permanently', async () => {
    vi.spyOn(api, 'getDataset').mockResolvedValue(demoMeta);
    vi.spyOn(api, 'getSchema').mockRejectedValue(new ApiClientError(500, 'internal_error', 'Schema down.'));
    renderImport();
    expect(await screen.findByText('Schema down.')).toBeInTheDocument();
    expect(screen.getByText(/Accepted: .csv up to 5 MB/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Drop a CSV file here, or click to browse/ })).toBeEnabled();
  });
});
