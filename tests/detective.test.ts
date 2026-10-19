import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { analyze, numeric, parseCsv, periodOf, prepareTables, type Investigation } from '../lib/detective/engine'
import { sampleInvestigation } from '../lib/detective/sample'
import { POST } from '../app/api/detective/route'
import { GET } from '../app/api/detective/config/route'
import { detectiveModels } from '../lib/detective/narrative'

const originalFetch = globalThis.fetch, originalKey = process.env.GEMINI_API_KEY
afterEach(() => { globalThis.fetch = originalFetch; if (originalKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalKey })
const file = (text: string) => ({ name: 'input.csv', text })
function simple(text = 'period,metric,region\nA,100,North\nB,80,North\nA,50,South\nB,60,South'): Investigation { return { files: [file(text)], mapping: { period: 'period', metric: 'metric', segments: ['region'] }, baseline: 'A', comparison: 'B', question: 'What changed?' } }
let caller = 0
function request(body: unknown, origin = 'https://portfolio.test') { return new Request('https://portfolio.test/api/detective', { method: 'POST', headers: { origin, 'Content-Type': 'application/json', 'x-forwarded-for': `detective-test-${++caller}` }, body: JSON.stringify(body) }) }
const narrative = { summary: 'The reported decrease is larger than the reference-formula decrease.', findings: [{ title: 'A measurement discrepancy is present.', explanation: 'Validate the supplied rates and affected source records.', kind: 'observed', evidenceIds: ['F1', 'M1'] }], nextSteps: ['Validate the reference rates.'], limitations: ['Reference data is not independently verified.'] }
const mockGemini = (result: unknown) => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(result) }] } }] })

test('sample separates a large reported decline from a smaller real reference-formula decline', () => {
  const report = analyze(sampleInvestigation())
  assert.equal(report.totalRows, 336); assert.equal(report.beforeRows, 168); assert.equal(report.afterRows, 168)
  assert.equal(report.before, 840000); assert.equal(report.after, 582400); assert.equal(report.delta, -257600)
  assert.ok(Math.abs(report.change! + 30.666666666666668) < 1e-10)
  assert.ok(Math.abs(report.adjustment!.before - 840000) < .001)
  assert.ok(Math.abs(report.adjustment!.after - 784000) < .001)
  assert.ok(Math.abs(report.adjustment!.delta + 56000) < .001)
  assert.ok(Math.abs(report.adjustment!.discrepancy + 201600) < .001)
  assert.equal(report.adjustment!.mismatches, 56)
  for (const dimension of ['region', 'channel']) assert.equal(report.segments.filter(item => item.dimension === dimension).reduce((sum, item) => sum + item.delta, 0), report.delta)
  assert.equal(report.excludedRows + report.duplicateRows + report.unmatchedRows, 0)
  assert.equal(report.segments.find(item => item.dimension === 'region' && item.value === 'North')!.delta, -257600)
})
test('CSV handles BOM, CRLF, embedded newlines, escaped quotes, semicolons and TSV', () => {
  const table = parseCsv(file('\uFEFFperiod,value,label\r\nA,1,"hello, \"\"world\"\"\nnext"\r\nB,2,ok\r\n'))
  assert.equal(table.rows[0].label, 'hello, "world"\nnext'); assert.equal(table.rows.length, 2)
  assert.equal(parseCsv(file('period;value\nA;1')).rows[0].value, '1')
  assert.equal(parseCsv(file('period\tvalue\nA\t1')).rows[0].value, '1')
})
test('malformed CSV, duplicate headers and oversized row counts are rejected', () => {
  for (const text of ['', 'a,a\n1,2', ',b\n1,2', 'a,b\n1', 'a,b\n"hello,2', 'a,b\n"x"bad,2', 'a,b']) assert.throws(() => parseCsv(file(text)))
  assert.throws(() => parseCsv(file('a\n' + Array(10001).fill('x').join('\n'))), /10,000/)
})
test('numeric parsing excludes missing, decorated, non-finite and unsafe values', () => {
  for (const value of ['', ' ', 'NaN', 'Infinity', '1,000', '$20', '1e50', '0x10']) assert.equal(numeric(value), null)
  assert.equal(numeric('0'), 0); assert.equal(numeric('-2.5'), -2.5); assert.equal(numeric('1e3'), 1000)
  assert.equal(periodOf('2026-02-20'), '2026-02'); assert.equal(periodOf('2026-02-30'), ''); assert.equal(periodOf('Q1'), 'Q1')
})
test('unique-key left join preserves row count, exposes unmatched rows and rejects multiplication', () => {
  const files = [file('period,metric,key\nA,1,a\nB,2,b'), { name: 'lookup.csv', text: 'key,rate\na,2' }]
  const joined = prepareTables(files, { leftKey: 'key', rightKey: 'key' })
  assert.equal(joined.rows.length, 2); assert.equal(joined.unmatchedRows, 1); assert.equal(joined.rows[1].rate, '')
  assert.throws(() => prepareTables([files[0], file('key,rate\na,1\na,2')], { leftKey: 'key', rightKey: 'key' }), /unique/)
  assert.throws(() => prepareTables(files), /join/)
})
test('invalid numeric rows are excluded, duplicates retained, zero baseline percent undefined', () => {
  const result = analyze(simple('period,metric,region\nA,0,North\nB,10,North\nB,10,North\nB,nope,South'))
  assert.equal(result.before, 0); assert.equal(result.after, 20); assert.equal(result.change, null); assert.equal(result.excludedRows, 1); assert.equal(result.duplicateRows, 1)
})
test('new, disappearing, missing and negative-valued segments reconcile to the total delta', () => {
  const result = analyze(simple('period,metric,region\nA,20,Old\nB,30,New\nA,-10,\nB,-15,'))
  assert.equal(result.delta, 5); assert.equal(result.segments.reduce((sum, s) => sum + s.delta, 0), 5)
  assert.ok(result.segments.some(s => s.value === '(missing)'))
})
test('incomplete conversion never presents a partial reference total', () => {
  const input = simple('period,metric,region,amount,rate\nA,100,N,100,1\nB,80,N,80,')
  input.mapping.amount = 'amount'; input.mapping.rate = 'rate'
  const result = analyze(input)
  assert.equal(result.adjustment, null); assert.ok(result.warnings.some(item => item.includes('No partial')))
  input.mapping.rate = undefined; assert.throws(() => analyze(input), /both amount and rate/)
})
test('identical periods, nonexistent columns and nonnumeric metrics fail explicitly', () => {
  assert.throws(() => analyze({ ...simple(), comparison: 'A' }), /different periods/)
  assert.throws(() => analyze({ ...simple(), comparison: 'C' }), /Both periods/)
  assert.throws(() => analyze({ ...simple(), mapping: { period: 'period', metric: 'missing', segments: [] } }), /missing/)
  assert.throws(() => analyze({ ...simple(), mapping: { period: 'period', metric: 'region', segments: [] } }), /valid numeric/)
})
test('config never returns server credentials', async () => {
  process.env.GEMINI_API_KEY = 'sentinel-secret'
  const text = await GET().text(); assert.equal(JSON.parse(text).configured, true); assert.ok(!text.includes('sentinel-secret'))
})
test('API recomputes evidence and sends summaries rather than raw CSVs to Gemini', async () => {
  process.env.GEMINI_API_KEY = 'sentinel-secret'; let called = false
  globalThis.fetch = async (_url, init) => {
    called = true; const body = JSON.parse(String(init?.body)), text = JSON.stringify(body)
    assert.equal((init?.headers as Record<string, string>)['x-goog-api-key'], 'sentinel-secret')
    assert.ok(text.includes('840,000')); assert.ok(!text.includes('ORD-1')); assert.ok(!text.includes('sentinel-secret'))
    assert.equal(body.generationConfig.responseMimeType, 'application/json')
    return mockGemini(narrative)
  }
  const response = await POST(request(sampleInvestigation())), data = await response.json()
  assert.equal(response.status, 200); assert.equal(data.report.before, 840000); assert.equal(data.narrative.findings[0].kind, 'observed'); assert.equal(called, true)
  assert.ok(!JSON.stringify(data).includes('sentinel-secret'))
})
test('missing key and upstream quota failures preserve useful computed results', async () => {
  delete process.env.GEMINI_API_KEY; globalThis.fetch = async () => { throw Error('Must not call') }
  let response = await POST(request(simple())), data = await response.json()
  assert.equal(response.status, 200); assert.equal(data.report.after, 140); assert.equal(data.narrative, null); assert.match(data.aiError, /not configured/)
  process.env.GEMINI_API_KEY = 'sentinel-secret'; globalThis.fetch = async () => new Response('private provider payload', { status: 429 })
  response = await POST(request(simple())); data = await response.json()
  assert.equal(response.status, 200); assert.equal(data.report.delta, -10); assert.match(data.aiError, /quota/); assert.ok(!JSON.stringify(data).includes('private provider'))
})
test('foreign origins, invalid payloads and huge bodies do not reach Gemini', async () => {
  globalThis.fetch = async () => { throw Error('Must not call') }
  assert.equal((await POST(request(simple(), 'https://evil.test'))).status, 403)
  assert.equal((await POST(request({ ...simple(), question: 'x' }))).status, 400)
  assert.equal((await POST(request({ ...simple(), baseline: 'A', comparison: 'A' }))).status, 400)
  assert.equal((await POST(request({ data: 'a'.repeat(2800001) }))).status, 413)
})
test('invented evidence IDs and malformed Gemini JSON are rejected without losing the report', async () => {
  process.env.GEMINI_API_KEY = 'sentinel-secret'
  globalThis.fetch = async () => mockGemini({ ...narrative, findings: [{ ...narrative.findings[0], evidenceIds: ['FAKE'] }] })
  let data = await (await POST(request(sampleInvestigation()))).json()
  assert.equal(data.narrative, null); assert.match(data.aiError, /evidence/); assert.equal(data.report.before, 840000)
  globalThis.fetch = async () => mockGemini({ summary: 'missing fields' })
  data = await (await POST(request(sampleInvestigation()))).json(); assert.equal(data.narrative, null); assert.match(data.aiError, /unreadable/)
})
test('per-instance request budget bounds repeated investigation attempts', async () => {
  delete process.env.GEMINI_API_KEY
  const repeated = new Request('https://portfolio.test/api/detective', { method: 'POST', headers: { origin: 'https://portfolio.test', 'Content-Type': 'application/json', 'x-forwarded-for': 'fixed-detective-caller' }, body: JSON.stringify(simple()) })
  for (let i = 0; i < 4; i++) assert.equal((await POST(repeated.clone())).status, 200)
  assert.equal((await POST(repeated.clone())).status, 429)
})

test('a transient Gemini failure is retried and returns a validated narrative', async () => {
  process.env.GEMINI_API_KEY = 'sentinel-secret'; let calls = 0
  globalThis.fetch = async () => ++calls === 1 ? new Response('private provider payload', { status: 503 }) : mockGemini(narrative)
  const data = await (await POST(request(sampleInvestigation()))).json()
  assert.equal(calls, 2); assert.equal(data.aiError, null); assert.equal(data.narrative.summary, narrative.summary)
})
test('persistent primary unavailability switches models and reports the actual successful model', async () => {
  process.env.GEMINI_API_KEY = 'sentinel-secret'; const models: string[] = []
  globalThis.fetch = async url => {
    models.push(String(url).split('/models/')[1].split(':')[0])
    return models.length < 3 ? new Response('private provider payload', { status: 503 }) : mockGemini(narrative)
  }
  const data = await (await POST(request(sampleInvestigation()))).json()
  assert.equal(models.length, 3); assert.equal(models[0], models[1]); assert.equal(models[0], detectiveModels().model); assert.equal(models[2], detectiveModels().fallbackModel)
  assert.equal(data.model, models[2]); assert.equal(data.aiError, null); assert.equal(data.narrative.summary, narrative.summary)
})
test('invalid credentials, invalid input, billing and quotas do not cause retries or model switching', async () => {
  process.env.GEMINI_API_KEY = 'sentinel-secret'
  for (const status of [400, 401, 402, 403, 429]) {
    let calls = 0
    globalThis.fetch = async () => { calls++; return new Response('private provider payload', { status }) }
    const data = await (await POST(request(simple()))).json()
    assert.equal(calls, 1); assert.equal(data.narrative, null); assert.equal(data.report.delta, -10)
    assert.ok(!JSON.stringify(data).includes('private provider payload'))
  }
})
test('retries stop after three provider calls and preserve the computed report', async () => {
  process.env.GEMINI_API_KEY = 'sentinel-secret'; let calls = 0
  globalThis.fetch = async () => { calls++; return new Response('provider unavailable', { status: 503 }) }
  const data = await (await POST(request(simple()))).json()
  assert.equal(calls, 3); assert.equal(data.narrative, null); assert.equal(data.report.delta, -10)
})
test('cancelling during retry backoff prevents additional provider calls', async () => {
  process.env.GEMINI_API_KEY = 'sentinel-secret'; let calls = 0
  const abort = new AbortController()
  globalThis.fetch = async () => { calls++; queueMicrotask(() => abort.abort()); return new Response('provider unavailable', { status: 503 }) }
  const response = await POST(new Request(request(simple()), { signal: abort.signal }))
  assert.equal(response.status, 499); assert.equal(calls, 1)
})
