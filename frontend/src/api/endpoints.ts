import type {
  DatasetActionResponse,
  DatasetMeta,
  FilterParams,
  GranularityParam,
  HealthResponse,
  ImportCommitResponse,
  ImportPreview,
  InsightsResponse,
  OverviewResponse,
  ProductSortField,
  ProductsResponse,
  QualityReport,
  SalesResponse,
  SchemaInfo,
  SortOrder,
  TransactionSortField,
  TransactionsResponse,
  TransactionStatusFilter,
} from '../types/api';
import { apiRequest, type QueryValue } from './client';

function filterQuery(filters: FilterParams): Record<string, QueryValue> {
  return {
    start: filters.start,
    end: filters.end,
    category: filters.category,
    product: filters.product,
    segment: filters.segment,
    region: filters.region,
    channel: filters.channel,
  };
}

export const api = {
  health(signal?: AbortSignal): Promise<HealthResponse> {
    return apiRequest('/health', { signal });
  },

  getDataset(signal?: AbortSignal): Promise<DatasetMeta> {
    return apiRequest('/dataset', { signal });
  },

  getSchema(signal?: AbortSignal): Promise<SchemaInfo> {
    return apiRequest('/dataset/schema', { signal });
  },

  getOverview(filters: FilterParams, signal?: AbortSignal): Promise<OverviewResponse> {
    return apiRequest('/overview', { query: filterQuery(filters), signal });
  },

  getSales(
    filters: FilterParams & { granularity?: GranularityParam },
    signal?: AbortSignal,
  ): Promise<SalesResponse> {
    return apiRequest('/sales', {
      query: { ...filterQuery(filters), granularity: filters.granularity ?? 'auto' },
      signal,
    });
  },

  getProducts(
    filters: FilterParams & { sort?: ProductSortField; order?: SortOrder },
    signal?: AbortSignal,
  ): Promise<ProductsResponse> {
    return apiRequest('/products', {
      query: { ...filterQuery(filters), sort: filters.sort, order: filters.order },
      signal,
    });
  },

  getTransactions(
    filters: FilterParams & {
      search?: string;
      status?: TransactionStatusFilter;
      sort?: TransactionSortField;
      order?: SortOrder;
      page?: number;
      page_size?: number;
    },
    signal?: AbortSignal,
  ): Promise<TransactionsResponse> {
    return apiRequest('/transactions', {
      query: {
        ...filterQuery(filters),
        search: filters.search,
        status: filters.status,
        sort: filters.sort,
        order: filters.order,
        page: filters.page,
        page_size: filters.page_size,
      },
      signal,
    });
  },

  getQuality(signal?: AbortSignal): Promise<QualityReport> {
    return apiRequest('/quality', { signal });
  },

  getInsights(filters: FilterParams, signal?: AbortSignal): Promise<InsightsResponse> {
    return apiRequest('/insights', { query: filterQuery(filters), signal });
  },

  previewImport(file: File, signal?: AbortSignal): Promise<ImportPreview> {
    const body = new FormData();
    body.append('file', file, file.name);
    return apiRequest('/dataset/import/preview', { method: 'POST', body, signal });
  },

  commitImport(file: File): Promise<ImportCommitResponse> {
    const body = new FormData();
    body.append('file', file, file.name);
    return apiRequest('/dataset/import', { method: 'POST', body });
  },

  loadSample(): Promise<DatasetActionResponse> {
    return apiRequest('/dataset/sample', { method: 'POST' });
  },

  resetDataset(): Promise<DatasetActionResponse> {
    return apiRequest('/dataset/reset', { method: 'POST' });
  },
};
