import { hasGemini } from '@/lib/rag/gemini'
import { detectiveModels } from '@/lib/detective/narrative'
import { json } from '@/lib/rag/http'
export const dynamic = 'force-dynamic'
export function GET() { return json({ configured: hasGemini(), model: detectiveModels().model }) }
