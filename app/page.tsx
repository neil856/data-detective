import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowLeft, ScanSearch } from 'lucide-react'
import { DetectiveWorkspace } from '@/components/lab/detective-workspace'
import './detective.css'

export const metadata: Metadata = { title: 'Data Detective · AI Lab', description: 'Investigate metric changes with reproducible CSV analysis, inspectable evidence and Gemini explanations.' }
export default function DetectivePage() {
  return <main id="main" className="dd-page relative z-10"><div className="dd-shell">
    <div className="dd-topline"><Link href="https://palashverma.tech/lab" className="dd-back"><ArrowLeft size={15} aria-hidden /> Back to AI Lab</Link><Link href="https://palashverma.tech" className="dd-portfolio-link">Back to portfolio ↗</Link></div>
    <header className="dd-hero"><div><p className="dd-kicker"><ScanSearch size={15} aria-hidden /> EXPERIMENT 04 / DATA INVESTIGATION</p><h1>Data <em>Detective.</em><span className="dd-hero-period" aria-hidden /></h1><p>Your metrics changed. Find out what the evidence actually says.</p></div><div className="dd-hero-note">BUILT BY PALASH VERMA<span>Question. Trace. Understand.</span></div></header>
    <DetectiveWorkspace />
  </div></main>
}
