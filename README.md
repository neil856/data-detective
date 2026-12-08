# Data Detective

Investigate business metric changes with related CSVs, reproducible calculations and Gemini explanations linked to inspectable evidence.

**[Live demo](https://data-detective-three.vercel.app)** · [Portfolio case study](https://palashverma.tech/projects/data-detective) · [All projects](https://palashverma.tech)

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js) ![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white) ![Gemini](https://img.shields.io/badge/Gemini-API-8E75B2?logo=googlegemini&logoColor=white) ![License: MIT](https://img.shields.io/badge/License-MIT-lime.svg)

## The problem

A revenue drop may reflect a real business change, a measurement discrepancy, or both. A useful investigation needs verifiable calculations and clear limits on what the data proves.

## Approach

Built a native portfolio workspace that joins a main CSV with a unique-key lookup, compares two periods and decomposes changes by segment. Deterministic TypeScript computes every metric; Gemini interprets a bounded evidence ledger with validated citations. A synthetic case separates a conversion discrepancy from an underlying regional decline.

## Features

- CSV and TSV ingestion with explicit period, metric and segment mapping
- Validated left joins with duplicate-key rejection and unmatched-row checks
- Period comparisons, segment contributions and optional amount × reference-rate reconciliation
- Gemini explanations that distinguish observed evidence from unproven hypotheses
- Inspectable evidence, source preview and downloadable reports and reproducible case JSON
- Server-only Gemini credentials and usable computed reports when AI is unavailable

## Tech stack

Next.js · TypeScript · Gemini API · CSV Analysis · Data Quality · Structured Outputs

## Run it locally

Requires Node.js 24+ and pnpm.

```bash
pnpm install
cp .env.example .env.local   # add your Gemini API key
pnpm dev                     # http://localhost:3000
```

| Command | What it does |
|---|---|
| `pnpm dev` | Start the development server |
| `pnpm build` | Production build |
| `pnpm test` | Run the unit and route tests |
| `pnpm typecheck` | Type-check the project |

### Environment variables

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Required for the Gemini features. Get one at https://aistudio.google.com/apikey |
| `GEMINI_DETECTIVE_FALLBACK_MODEL` | Optional model override |
| `GEMINI_DETECTIVE_MODEL` | Optional model override |
| `GEMINI_EMBEDDING_MODEL` | Optional model override |
| `GEMINI_FALLBACK_MODEL` | Optional model override |
| `GEMINI_MODEL` | Optional model override |

The Gemini key is only read on the server; it is never sent to the browser.

## Deploy

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/neil856/data-detective&env=GEMINI_API_KEY)

## About

Built by [Palash Verma](https://palashverma.tech). It also runs inside the portfolio at [palashverma.tech/lab/detective](https://palashverma.tech/lab/detective).

Licensed under the [MIT License](LICENSE).
