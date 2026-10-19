'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronDown, Download, FileSpreadsheet, FlaskConical, FolderOpen, Loader2, Search, ShieldCheck, Sparkles, Upload, X } from 'lucide-react'
import { analyze, formatNumber, LIMITS, numeric, parseCsv, periodOf, prepareTables, type CsvFile, type Investigation, type Mapping, type Report } from '@/lib/detective/engine'
import { sampleInvestigation } from '@/lib/detective/sample'
import type { Narrative } from '@/lib/detective/narrative'

type Tab = 'overview' | 'evidence' | 'data'
const emptyMapping: Mapping = { period: '', metric: '', segments: [] }
const percent = (value: number | null) => value === null ? 'N/A · zero baseline' : `${value > 0 ? '+' : ''}${value.toFixed(1)}%`
const signed = (value: number) => `${value > 0 ? '+' : ''}${formatNumber(value)}`

function suggested(files: CsvFile[], join?: Investigation['join']) {
  const table = prepareTables(files, join), columns = table.columns
  const period = columns.find(column => /^(date|month|period|order_date|transaction_date)$/i.test(column)) || columns[0]
  const numbers = columns.filter(column => column !== period && table.rows.slice(0, 30).some(row => numeric(row[column]) !== null))
  const metric = numbers.find(column => /^(revenue_usd|revenue|sales|net_sales|profit|amount|total)$/i.test(column)) || numbers[0] || ''
  const segments = columns.filter(column => /^(region|channel|category|country|product)$/i.test(column) && column !== metric && column !== period).slice(0, 2)
  const periods = [...new Set(table.rows.map(row => periodOf(row[period])).filter(Boolean))].sort()
  return { mapping: { period, metric, segments }, baseline: periods.at(-2) || periods[0] || '', comparison: periods.at(-1) || '' }
}

export function DetectiveWorkspace() {
  const [files, setFiles] = useState<CsvFile[]>([])
  const [join, setJoin] = useState<Investigation['join']>()
  const [mapping, setMapping] = useState<Mapping>(emptyMapping)
  const [baseline, setBaseline] = useState(''), [comparison, setComparison] = useState('')
  const [question, setQuestion] = useState('Why did revenue change? Check data quality and identify the largest contributors.')
  const [report, setReport] = useState<Report | null>(null), [narrative, setNarrative] = useState<Narrative | null>(null)
  const [caseInput, setCaseInput] = useState<Investigation | null>(null)
  const [tab, setTab] = useState<Tab>('overview'), [error, setError] = useState(''), [aiError, setAiError] = useState('')
  const [configured, setConfigured] = useState<boolean | null>(null), [model, setModel] = useState(''), [busy, setBusy] = useState(false), [reading, setReading] = useState(false), [isSample, setIsSample] = useState(false)
  const [notice, setNotice] = useState('')
  const controller = useRef<AbortController | null>(null), generation = useRef(0)
  const upload = useRef<HTMLInputElement>(null), lookupUpload = useRef<HTMLInputElement>(null)
  const tables = useMemo(() => files.map(file => parseCsv(file)), [files])
  const prepared = useMemo(() => { try { return files.length ? { table: prepareTables(files, join), error: '' } : { table: null, error: '' } } catch (cause) { return { table: null, error: cause instanceof Error ? cause.message : 'Check the CSV mapping.' } } }, [files, join])
  const periods = useMemo(() => [...new Set(prepared.table?.rows.map(row => periodOf(row[mapping.period] || '')).filter(Boolean) || [])].sort(), [prepared.table, mapping.period])

  useEffect(() => {
    let active = true
    fetch('/api/detective/config').then(response => response.ok ? response.json() : Promise.reject(new Error())).then(data => { if (active) { setConfigured(data.configured); setModel(data.model) } }).catch(() => { if (active) setConfigured(false) })
    return () => { active = false; generation.current++; controller.current?.abort() }
  }, [])

  function invalidate() { generation.current++; controller.current?.abort(); controller.current = null; setBusy(false); setReport(null); setNarrative(null); setCaseInput(null); setAiError(''); setNotice(''); setError('') }
  function loadSample() {
    invalidate(); const input = sampleInvestigation(); setFiles(input.files); setJoin(input.join); setMapping(input.mapping); setBaseline(input.baseline); setComparison(input.comparison); setQuestion(input.question); setIsSample(true); setTab('overview')
  }
  function reset() { invalidate(); setFiles([]); setJoin(undefined); setMapping(emptyMapping); setBaseline(''); setComparison(''); setIsSample(false) }
  async function readFile(file: File | undefined, lookup: boolean) {
    if (!file) return
    setReading(true); setError('')
    try {
      if (file.size > 2_800_000) throw new Error('This file is too large. Use a CSV under 2.8 MB and 10,000 rows.')
      if (!/\.(csv|tsv)$/i.test(file.name)) throw new Error('Choose a .csv or .tsv file.')
      const nextFile = { name: file.name.slice(0, 120), text: await file.text() }; parseCsv(nextFile)
      const next = lookup ? [files[0], nextFile] : [nextFile]
      if (next.reduce((sum, item) => sum + item.text.length, 0) > LIMITS.characters) throw new Error('The combined files exceed the 1.8 million character limit.')
      let nextJoin: Investigation['join']
      if (next.length === 2) { const left = parseCsv(next[0]), right = parseCsv(next[1]); const shared = left.columns.find(column => right.columns.includes(column)); nextJoin = { leftKey: shared || left.columns[0], rightKey: shared || right.columns[0] } }
      invalidate(); setFiles(next); setJoin(nextJoin); setIsSample(false)
      try { const defaults = suggested(next, nextJoin); setMapping(defaults.mapping); setBaseline(defaults.baseline); setComparison(defaults.comparison) } catch { setMapping(emptyMapping); setBaseline(''); setComparison('') }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'This file could not be opened.') }
    finally { setReading(false); if (upload.current) upload.current.value = ''; if (lookupUpload.current) lookupUpload.current.value = '' }
  }
  function changeJoin(next: NonNullable<Investigation['join']>) {
    invalidate(); setJoin(next)
    try { const defaults = suggested(files, next); setMapping(defaults.mapping); setBaseline(defaults.baseline); setComparison(defaults.comparison) } catch { /* Show preparation error, retain the editable join controls. */ }
  }
  function updateMapping(next: Mapping) { invalidate(); setMapping(next) }
  async function investigate(event: React.FormEvent) {
    event.preventDefault(); if (busy || reading) return
    setError(''); setAiError(''); setNotice(''); setNarrative(null)
    const input: Investigation = { files, join, mapping, baseline, comparison, question: question.trim() }
    try {
      if (input.question.length < 3) throw new Error('Add a question of at least three characters.')
      const computed = analyze(input)
      setReport(computed); setCaseInput(input); setTab('overview')
      if (new TextEncoder().encode(JSON.stringify(input)).length > 2_700_000) throw new Error('The encoded files exceed the server request limit. The computed report is ready; use smaller CSVs for Gemini.')
      const abort = new AbortController(), token = ++generation.current; controller.current = abort; setBusy(true)
      try {
        const response = await fetch('/api/detective', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal: abort.signal })
        const data = await response.json().catch(() => ({ error: 'The server returned an unreadable response.' }))
        if (!response.ok) throw new Error(data.error || 'The explanation could not finish.')
        if (generation.current === token) { setReport(data.report); setNarrative(data.narrative); setAiError(data.aiError || ''); if (data.model) setModel(data.model) }
      } catch (cause) { if (!abort.signal.aborted && generation.current === token) setAiError(cause instanceof Error ? cause.message : 'Gemini is unavailable. Your computed report is still ready.') }
      finally { if (generation.current === token) { setBusy(false); controller.current = null } }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Check the analysis settings.') }
  }
  function download(kind: 'json' | 'markdown') {
    if (!report || !caseInput) return
    const content = kind === 'json' ? JSON.stringify({ version: 1, engine: 'Data Detective / deterministic sums and left lookup join', input: caseInput, report, narrative, aiError: aiError || null, model: narrative ? model : null }, null, 2) : `# Data Detective investigation\n\nQuestion: ${caseInput.question}\n\n${narrative?.summary || 'Computed evidence report; no AI explanation available.'}\n\n## Evidence\n${report.evidence.map(e => `- [${e.id}] ${e.label}: ${e.detail}`).join('\n')}\n\n## Findings\n${narrative?.findings.map(f => `- ${f.kind}: ${f.title}. ${f.explanation} [${f.evidenceIds.join(', ')}]`).join('\n') || 'See the computed evidence above.'}\n\n## Limitations\n${[...report.warnings, ...(narrative?.limitations || [])].map(w => `- ${w}`).join('\n')}\n\n## Next steps\n${narrative?.nextSteps.map(s => `- ${s}`).join('\n') || 'Review source records and validate the reference data.'}`
    const url = URL.createObjectURL(new Blob([content], { type: kind === 'json' ? 'application/json' : 'text/markdown' })), link = document.createElement('a')
    link.href = url; link.download = `data-detective-case.${kind === 'json' ? 'json' : 'md'}`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); setNotice(kind === 'json' ? 'Case downloaded, including your source CSVs and analysis settings.' : 'Report downloaded.')
  }
  const ready = Boolean(prepared.table && mapping.metric && mapping.period && baseline && comparison && baseline !== comparison)
  return <div className="dd-workspace">
    <div className="dd-statusbar"><span><i className={narrative ? 'dd-dot live' : 'dd-dot'} />{configured === null ? 'Checking configuration…' : configured ? 'Gemini configured' : 'Computed analysis available'}{narrative && ' · response received'}</span><span><ShieldCheck size={13} aria-hidden /> Key stays on the server</span></div>
    <div className="dd-layout">
      <aside className="dd-sidebar" aria-label="Investigation setup">
        <div className="dd-side-heading"><span className="dd-kicker">01 / THE INPUT</span>{files.length > 0 && <button type="button" className="dd-icon" aria-label="Clear investigation" onClick={reset} disabled={busy || reading}><X size={15} /></button>}</div>
        <h2>Follow the data.</h2><p className="dd-muted">Bring your CSVs, or open a case with a hidden twist.</p>
        <button type="button" className="dd-sample" onClick={loadSample} disabled={busy || reading}><FlaskConical size={18} aria-hidden /><span>Load the revenue mystery<small>Synthetic sales + reference rates</small></span><ArrowRight size={16} aria-hidden /></button>
        <input ref={upload} type="file" accept=".csv,.tsv" className="dd-file-input" aria-label="Upload main CSV" disabled={busy || reading} onChange={event => void readFile(event.target.files?.[0], false)} />
        <input ref={lookupUpload} type="file" accept=".csv,.tsv" className="dd-file-input" aria-label="Upload lookup CSV" disabled={busy || reading || !files.length} onChange={event => void readFile(event.target.files?.[0], true)} />
        <button type="button" className="dd-upload" onClick={() => upload.current?.click()} disabled={busy || reading}><Upload size={17} aria-hidden />{reading ? 'Reading CSV…' : files.length ? 'Replace main CSV' : 'Upload your main CSV'}<small>CSV / TSV · up to 10,000 rows</small></button>
        {files.map((file, i) => <div className="dd-file" key={i}><FileSpreadsheet size={18} aria-hidden /><div><strong title={file.name}>{file.name}</strong><span>{i === 0 ? 'Main data' : 'Lookup table'} · {tables[i].rows.length.toLocaleString()} rows</span></div>{i === 1 && <button type="button" className="dd-icon" aria-label="Remove lookup CSV" disabled={busy} onClick={() => { invalidate(); const next = [files[0]]; setFiles(next); setJoin(undefined); const defaults = suggested(next); setMapping(defaults.mapping); setBaseline(defaults.baseline); setComparison(defaults.comparison); setIsSample(false) }}><X size={14} /></button>}</div>)}
        {files.length > 0 && <button className="dd-text-button" type="button" onClick={() => lookupUpload.current?.click()} disabled={busy || reading}>+ {files.length === 2 ? 'Replace' : 'Add'} lookup CSV</button>}
        {isSample && <p className="dd-sample-note">DEMO CASE 004<br />The dashboard says revenue fell. Is the business in trouble, or is the measurement broken?</p>}
        {tables.length === 2 && <div className="dd-join"><p className="dd-kicker">RELATED DATA / LEFT JOIN</p><label>Main key<select value={join?.leftKey || ''} disabled={busy} onChange={event => changeJoin({ leftKey: event.target.value, rightKey: join?.rightKey || tables[1].columns[0] })}>{tables[0].columns.map(column => <option key={column}>{column}</option>)}</select></label><label>Lookup key<select value={join?.rightKey || ''} disabled={busy} onChange={event => changeJoin({ leftKey: join?.leftKey || tables[0].columns[0], rightKey: event.target.value })}>{tables[1].columns.map(column => <option key={column}>{column}</option>)}</select></label><small>Lookup keys must be unique. No silent row multiplication.</small></div>}
        {prepared.error && <p className="dd-error" role="alert">{prepared.error}</p>}
        <div className="dd-side-footer"><FolderOpen size={15} aria-hidden /><span>Files stay in this tab until you investigate. No account or upload storage.</span></div>
      </aside>
      <div className="dd-main">
        <form onSubmit={investigate} className="dd-question-panel">
          <div className="dd-panel-heading"><label className="dd-kicker" htmlFor="dd-question">02 / THE QUESTION</label><span>Evidence first. Explanation second.</span></div>
          <textarea id="dd-question" value={question} maxLength={1200} disabled={busy} onChange={event => { invalidate(); setQuestion(event.target.value) }} placeholder="What changed, and what might explain it?" rows={2} />
          {prepared.table && <details className="dd-settings" open={!report}><summary>Analysis settings <ChevronDown size={14} aria-hidden /></summary><div className="dd-controls">
            <label>Period / date<select aria-label="Period column" value={mapping.period} disabled={busy} onChange={event => { const period = event.target.value; updateMapping({ ...mapping, period }); const values = [...new Set(prepared.table!.rows.map(row => periodOf(row[period])).filter(Boolean))].sort(); setBaseline(values.at(-2) || values[0] || ''); setComparison(values.at(-1) || '') }}><option value="">Choose column</option>{prepared.table.columns.map(column => <option key={column}>{column}</option>)}</select></label>
            <label>Metric to sum<select aria-label="Metric column" value={mapping.metric} disabled={busy} onChange={event => updateMapping({ ...mapping, metric: event.target.value })}><option value="">Choose numeric column</option>{prepared.table.columns.map(column => <option key={column}>{column}</option>)}</select></label>
            <label>Baseline<select aria-label="Baseline period" value={baseline} disabled={busy} onChange={event => { invalidate(); setBaseline(event.target.value) }}><option value="">Choose period</option>{periods.slice(0, 240).map(period => <option key={period}>{period}</option>)}</select></label>
            <label>Compare with<select aria-label="Comparison period" value={comparison} disabled={busy} onChange={event => { invalidate(); setComparison(event.target.value) }}><option value="">Choose period</option>{periods.slice(0, 240).map(period => <option key={period}>{period}</option>)}</select></label>
            <fieldset className="dd-segment-options"><legend>Break down by · up to 3</legend>{prepared.table.columns.filter(column => column !== mapping.period && column !== mapping.metric).map(column => <label key={column}><input type="checkbox" checked={mapping.segments.includes(column)} disabled={busy || (mapping.segments.length >= 3 && !mapping.segments.includes(column))} onChange={event => updateMapping({ ...mapping, segments: event.target.checked ? [...mapping.segments, column] : mapping.segments.filter(item => item !== column) })} />{column}</label>)}</fieldset>
            <details className="dd-reconcile"><summary>Optional: reconcile a conversion</summary><p>Compare the reported metric with amount × supplied reference rate. Use rates in the same currency/unit as your metric.</p><div><label>Original amount<select aria-label="Original amount column" value={mapping.amount || ''} disabled={busy} onChange={event => updateMapping({ ...mapping, amount: event.target.value || undefined })}><option value="">No conversion check</option>{prepared.table.columns.map(column => <option key={column}>{column}</option>)}</select></label><span>×</span><label>Reference rate<select aria-label="Reference rate column" value={mapping.rate || ''} disabled={busy} onChange={event => updateMapping({ ...mapping, rate: event.target.value || undefined })}><option value="">Choose reference rate</option>{prepared.table.columns.map(column => <option key={column}>{column}</option>)}</select></label></div></details>
          </div><p className="dd-help">ISO dates → calendar months. Other period labels are compared exactly. Numeric cells must use a dot decimal, without currency symbols or thousands separators.</p></details>}
          <div className="dd-submit-row"><span>{files.length ? `${prepared.table?.rows.length.toLocaleString() || '—'} rows · ${files.length} ${files.length === 1 ? 'file' : 'related files'}` : 'Start by loading a sample or uploading a CSV.'}</span><div>{busy && <button type="button" className="dd-text-button" onClick={() => { generation.current++; controller.current?.abort(); setBusy(false); setAiError('AI explanation cancelled. Your computed evidence remains available.') }}>Cancel</button>}<button type="submit" className="dd-primary" disabled={busy || reading || !ready}>{busy ? <><Loader2 className="animate-spin" size={16} aria-hidden /> Investigating…</> : <><Search size={16} aria-hidden />{report ? 'Investigate again' : 'Investigate'}<ArrowRight size={16} aria-hidden /></>}</button></div></div>
          <p className="dd-privacy">When you investigate, CSVs are processed by this site’s server; only computed summaries and your question go to Google Gemini. Case downloads include the source CSVs.</p>
        </form>
        {error && <div className="dd-error dd-message" role="alert">{error}</div>}{notice && <div className="dd-notice dd-message" role="status"><Check size={15} aria-hidden />{notice}</div>}
        {!report ? <section className="dd-empty" aria-label="Investigation introduction"><div className="dd-orbit" aria-hidden><Search size={33} /><span>?</span><i /><i /><i /></div><span className="dd-kicker">THE NUMBERS ARE ONLY THE BEGINNING</span><h2>A drop is a clue.<br /><em>Find the story behind it.</em></h2><p>Trace the change. Challenge the measurement.<br />Keep every conclusion connected to evidence.</p><div className="dd-empty-steps"><span><b>01</b> Check the data</span><span><b>02</b> Trace the change</span><span><b>03</b> Explain with Gemini</span></div></section> : <section className="dd-results" aria-label="Investigation results" aria-busy={busy}>
          <div className="dd-result-heading"><div><p className="dd-kicker">03 / THE INVESTIGATION</p><h2>The evidence is in.</h2></div><div className="dd-export"><button type="button" onClick={() => download('markdown')}><Download size={14} aria-hidden /> Report</button><button type="button" onClick={() => download('json')}><Download size={14} aria-hidden /> Case JSON</button></div></div>
          <div className="dd-metrics"><div><span>BASELINE / {report.baseline}</span><strong>{formatNumber(report.before)}</strong><small>{report.beforeRows.toLocaleString()} valid rows</small></div><div><span>COMPARISON / {report.comparison}</span><strong>{formatNumber(report.after)}</strong><small>{report.afterRows.toLocaleString()} valid rows</small></div><div className="dd-metric-change"><span>REPORTED CHANGE</span><strong>{percent(report.change)}</strong><small>{signed(report.delta)} · {report.metric}</small></div></div>
          <div className="dd-tabs" role="tablist" aria-label="Report views">{(['overview', 'evidence', 'data'] as const).map(item => <button key={item} role="tab" id={`dd-tab-${item}`} aria-selected={tab === item} aria-controls={`dd-panel-${item}`} tabIndex={tab === item ? 0 : -1} onKeyDown={event => { if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) { event.preventDefault(); const tabs: Tab[] = ['overview', 'evidence', 'data']; const next = event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (tabs.indexOf(item) + (event.key === 'ArrowRight' ? 1 : 2)) % 3; setTab(tabs[next]); document.getElementById(`dd-tab-${tabs[next]}`)?.focus() } }} onClick={() => setTab(item)}>{item === 'overview' ? 'Overview' : item === 'evidence' ? `Evidence ledger (${report.evidence.length})` : 'Data preview'}</button>)}</div>
          <div role="tabpanel" id={`dd-panel-${tab}`} aria-labelledby={`dd-tab-${tab}`} tabIndex={0}>
            {tab === 'overview' && <>
              {report.adjustment && <div className="dd-reconciliation"><div><span className="dd-kicker">MEASUREMENT CHECK / F1</span><h3>One metric. Two different stories.</h3><p>Reported change versus the supplied reference formula.</p></div><div className="dd-reconciliation-values"><span>Reported<strong>{percent(report.change)}</strong></span><ArrowRight size={20} aria-hidden /><span>Reference formula<strong>{percent(report.adjustment.change)}</strong></span></div><p className="dd-reconciliation-foot">{report.adjustment.mismatches} rows differ · {report.adjustment.formula}<br />A discrepancy is observed; the reference data still needs validation.</p></div>}
              <div className="dd-analysis-grid"><div className="dd-chart-card"><span className="dd-kicker">FOLLOW THE CHANGE</span><h3>Period totals</h3><div className="dd-trend">{report.trend.slice(-12).map(item => { const scale = Math.max(...report.trend.map(p => Math.abs(p.total)), 1); return <div key={item.period}><span>{item.period}</span><div><i style={{ width: `${Math.max(1, Math.abs(item.total) / scale * 100)}%` }} className={item.total < 0 ? 'negative' : ''} /></div><strong>{formatNumber(item.total)}</strong></div> })}</div>{report.trend.length > 12 && <p className="dd-help">Showing the last 12 periods. Full totals are included in Case JSON.</p>}</div><div className="dd-chart-card"><span className="dd-kicker">QUALITY AT A GLANCE</span><h3>Trust, then investigate.</h3><div className="dd-quality">{[['Excluded rows', report.excludedRows], ['Exact duplicates · retained', report.duplicateRows], ['Unmatched lookup rows', report.unmatchedRows]].map(([label, value]) => <div key={label}><span>{label}</span><strong className={value ? 'warning' : ''}>{value}</strong></div>)}</div><p className="dd-help">Checks cover structure, numeric values, duplicates and joins. They cannot establish that source records are true.</p></div></div>
              {mapping.segments.map(dimension => { const all = report.segments.filter(item => item.dimension === dimension), top = all.slice(0, 6), scale = Math.max(...top.map(item => Math.abs(item.delta)), 1); return <div className="dd-contributors" key={dimension}><div className="dd-contributors-title"><h3>Change by <em>{dimension}</em></h3><span>SUM OF CONTRIBUTIONS: {signed(all.reduce((sum, item) => sum + item.delta, 0))}</span></div>{top.map(item => <div className="dd-contribution" key={item.value}><span title={item.value}>{item.value}</span><div className="dd-contribution-track"><i className={item.delta < 0 ? 'negative' : 'positive'} style={{ width: `${Math.abs(item.delta) / scale * 100}%` }} /></div><strong>{signed(item.delta)}</strong><small>{percent(item.change)}</small></div>)}{all.length > 6 && <p className="dd-help">Top 6 of {all.length} categories by absolute change. The full breakdown is in Case JSON.</p>}</div> })}
              <section className="dd-ai" aria-label="Gemini explanation"><div className="dd-ai-heading"><span className="dd-kicker"><Sparkles size={14} aria-hidden /> GEMINI / THE INTERPRETATION</span><span>{narrative ? model : 'Computed evidence is available independently'}</span></div>{busy ? <div className="dd-ai-loading" role="status"><Loader2 size={20} className="animate-spin" aria-hidden /><div>Connecting the evidence.<span>Gemini is reviewing the computed facts and your question.</span></div></div> : narrative ? <><p className="dd-ai-summary">{narrative.summary}</p><div className="dd-findings">{narrative.findings.map((finding, i) => <article key={i}><span className={`dd-finding-kind ${finding.kind}`}>{finding.kind === 'observed' ? 'OBSERVED IN DATA' : 'HYPOTHESIS · UNPROVEN'}</span><h4>{finding.title}</h4><p>{finding.explanation}</p><div>{finding.evidenceIds.map(id => <button type="button" key={id} className="dd-evidence-link" onClick={() => { setTab('evidence'); setNotice(`Evidence ${id}: ${report.evidence.find(item => item.id === id)?.detail || ''}`) }} aria-label={`View evidence ${id}`}>[{id}] ↗</button>)}</div></article>)}</div><div className="dd-next"><h4>What to check next</h4><ol>{narrative.nextSteps.map((step, i) => <li key={i}>{step}</li>)}</ol></div></> : <p className="dd-muted" role={aiError ? 'alert' : undefined}>{aiError || 'Run an investigation to generate an explanation.'}</p>}</section>
              <details className="dd-limitations"><summary>Methods & limitations <ChevronDown size={14} aria-hidden /></summary><p>Sum aggregation. Unique-key left join. Absolute segment contributions. Percent change = (comparison − baseline) / |baseline|. A zero baseline has no percentage change. Exact duplicates are flagged, not removed. Reference formula = selected amount × selected rate; no partial adjusted total is shown if any included conversion input is invalid. Segment dimensions overlap and must not be added together.</p><ul>{[...report.warnings, ...(narrative?.limitations || [])].map((warning, i) => <li key={i}>{warning}</li>)}</ul></details>
            </>}
            {tab === 'evidence' && <div className="dd-ledger"><p>Calculated in code from the selected CSVs and settings. Gemini findings cite these records.</p>{report.evidence.map(item => <article key={item.id}><span>{item.id}</span><div><h3>{item.label}</h3><p>{item.detail}</p></div></article>)}</div>}
            {tab === 'data' && prepared.table && <div className="dd-data-preview"><p>First 8 joined rows · {prepared.table.rows.length.toLocaleString()} total · no rows are silently deduplicated.</p><div className="dd-table-scroll" tabIndex={0} aria-label="Scrollable CSV preview"><table><thead><tr>{prepared.table.columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead><tbody>{prepared.table.rows.slice(0, 8).map((row, i) => <tr key={i}>{prepared.table!.columns.map(column => <td key={column}>{row[column] || '—'}</td>)}</tr>)}</tbody></table></div></div>}
          </div>
        </section>}
      </div>
    </div>
    <footer className="dd-workspace-footer"><span><ShieldCheck size={14} aria-hidden /> Computed facts. Cited interpretation.</span><span>DATA DETECTIVE / AN EXPERIMENT BY PALASH VERMA</span></footer>
  </div>
}
