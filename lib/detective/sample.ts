import type { CsvFile, Investigation } from './engine'

/** Synthetic, deterministic ground truth. The currency rates are demo assumptions. */
export function sampleFiles(): CsvFile[] {
  const rows = ['order_id,date,region,channel,currency,exchange_key,amount_local,revenue_usd']
  let id = 1
  for (const month of ['01', '02']) for (let day = 1; day <= 28; day++) for (const [region, currency, rate] of [['North', 'INR', .012], ['South', 'USD', 1], ['West', 'EUR', 1.1]] as const) for (const [channel, share] of [['Online', .6], ['Retail', .4]] as const) {
    const actual = 10_000 * share * (month === '02' && region === 'North' ? .8 : 1)
    const reported = actual * (month === '02' && region === 'North' ? .1 : 1)
    rows.push([`ORD-${id++}`, `2026-${month}-${String(day).padStart(2, '0')}`, region, channel, currency, `${currency}-${month}`, (actual / rate).toFixed(6), reported.toFixed(2)].join(','))
  }
  return [{ name: 'sales.csv', text: rows.join('\n') }, { name: 'reference_rates.csv', text: 'exchange_key,expected_usd_rate\nINR-01,0.012\nUSD-01,1\nEUR-01,1.1\nINR-02,0.012\nUSD-02,1\nEUR-02,1.1' }]
}
export function sampleInvestigation(): Investigation {
  return { files: sampleFiles(), join: { leftKey: 'exchange_key', rightKey: 'exchange_key' }, mapping: { period: 'date', metric: 'revenue_usd', segments: ['region', 'channel'], amount: 'amount_local', rate: 'expected_usd_rate' }, baseline: '2026-01', comparison: '2026-02', question: 'Why did reported revenue drop? Separate the conversion discrepancy from the underlying sales change, and explain what the data cannot prove.' }
}
