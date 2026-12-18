# NEXUS — Business Intelligence Platform

NEXUS is a sales analytics and data-quality Business Intelligence application built with React, TypeScript, Tailwind CSS, Recharts, FastAPI, and Pandas.

Every metric, ranking, trend series, insight, and data-quality score is calculated on the backend from actual CSV dataset records.

## Architecture

```text
nexus-business/
├── backend/                  # FastAPI + Pandas analytical API
│   ├── app/
│   │   ├── main.py           # App factory, CORS, error handlers, /api/health
│   │   ├── config.py         # Environment-driven Settings
│   │   ├── models/           # Pydantic response/request schemas
│   │   ├── routers/          # analytics, quality, dataset endpoints
│   │   └── services/         # validation, analytics, insights, transactions, csv_import
│   ├── scripts/
│   │   └── generate_dataset.py  # Deterministic synthetic dataset generator
│   ├── tests/                # Pytest suite (110 tests)
│   ├── .env.example
│   └── requirements.txt
├── data/
│   ├── sales.csv             # Clean demo dataset (2,366 records, deterministic seed)
│   └── sales_problematic.csv # Validation fixture with intentional data-quality issues
├── frontend/                 # React + TypeScript + Vite SPA
│   ├── src/
│   │   ├── api/              # Typed HTTP client & endpoint wrappers
│   │   ├── components/       # Reusable UI, layout, charts, and data tables
│   │   ├── context/          # Dataset & filter state
│   │   ├── lib/              # Formatting, date helpers, hooks
│   │   ├── pages/            # Overview, Sales Analytics, Products, Quality, Insights, Explorer, Import
│   │   └── types/            # TypeScript API contracts
│   ├── .env.example
│   └── vercel.json           # SPA rewrite rules for Vercel
└── render.yaml               # Render Web Service blueprint for FastAPI backend
```

## Sections

- **Overview (`/`)** — Executive KPIs (Revenue, Orders, Average Order Value, Units Sold) with previous-period comparisons, revenue trend chart, category split, top products, and recent orders.
- **Sales Analytics (`/analytics`)** — Revenue & orders over time, AOV trend, category breakdown, product ranking, and revenue distribution.
- **Products (`/products`)** — Sortable, category-filterable product performance table with units sold, revenue, average selling price, and revenue contribution.
- **Data Quality (`/quality`)** — Row-level dataset integrity audit detecting missing values, duplicate records, invalid dates, invalid numbers, negative/zero quantities, invalid prices, and inconsistent categories, with a calculated quality score.
- **Business Insights (`/insights`)** — Deterministic, rule-based analytical findings explaining the underlying metrics.
- **Data Explorer (`/explorer`)** — Paginated, searchable, sortable, and filterable transaction ledger with line-item detail inspection.
- **Data Import (`/import`)** — CSV upload with schema validation, preview before commit, validation sample loader, and demo dataset reset.

## Local Development

### Prerequisites

- Python 3.11+
- Node.js 20+

### 1. Backend (FastAPI)

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt
cp .env.example .env
uvicorn app.main:app --reload --port 8000
```

API docs are available at `http://localhost:8000/docs` and health check at `http://localhost:8000/api/health`.

### 2. Frontend (Vite + React)

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:5173`.

## CSV Schema

Uploaded CSV files must contain all 12 required columns (header names are case-insensitive and whitespace-trimmed):

| Column | Type | Required | Constraints / Description | Example |
| :--- | :--- | :--- | :--- | :--- |
| `order_id` | `string` | Yes | Order identifier; shared by line items of the same order | `ORD-100001` |
| `order_date` | `date` | Yes | `YYYY-MM-DD` (or `YYYY/MM/DD`) | `2025-11-14` |
| `customer_id` | `string` | Yes | Customer identifier (no personal data) | `CUST-0042` |
| `customer_segment` | `string` | Yes | e.g. `Consumer`, `SMB`, `Mid-Market`, `Enterprise` | `SMB` |
| `region` | `string` | Yes | Sales region | `Europe` |
| `channel` | `string` | Yes | Sales channel | `Online Store` |
| `product_id` | `string` | Yes | Product identifier | `ACC-01` |
| `product_name` | `string` | Yes | Human-readable product name | `Mechanical Keyboard K2` |
| `category` | `string` | Yes | Product category (each `product_id` must map to one category) | `Accessories` |
| `quantity` | `integer` | Yes | Whole number from `1` to `10,000` | `2` |
| `unit_price` | `number` | Yes | Greater than `0` and at most `100,000` | `129.00` |
| `discount_pct` | `number` | Yes | Percentage between `0` and `90` (`0` for no discount) | `5` |

Line revenue is calculated as `quantity * unit_price * (1 - discount_pct / 100)`.

## Verification

### Backend tests

```bash
cd backend
.venv/bin/pytest
```

### Frontend tests, typecheck, lint & production build

```bash
cd frontend
npm test
npm run typecheck
npm run lint
npm run build
```

## Deployment

### Backend on Render

1. Create a new **Web Service** on Render connected to this repository (or use `render.yaml` as a Blueprint).
2. Keep the repository root as the working context so `data/sales.csv` and `data/sales_problematic.csv` are available:
   - **Build Command:** `pip install -r backend/requirements.txt`
   - **Start Command:** `cd backend && uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - **Health Check Path:** `/api/health`
3. Set `NEXUS_CORS_ORIGINS` to your deployed frontend URL (e.g. `https://your-app.vercel.app`).

### Frontend on Vercel

1. Import the repository in Vercel and set **Root Directory** to `frontend`.
2. Framework preset: **Vite** (`npm run build`, output directory `dist`).
3. Set environment variable `VITE_API_BASE_URL` to your Render API URL (e.g. `https://nexus-api.onrender.com`).
4. `frontend/vercel.json` is included so client-side routes rewrite cleanly to `/index.html`.
