import { z } from 'zod'
import { analyze, DataError, LIMITS } from '@/lib/detective/engine'
import { explain } from '@/lib/detective/narrative'
import { hasGemini, modelConfig, RagError } from '@/lib/rag/gemini'
import { errorResponse, guard, json, readJSON } from '@/lib/rag/http'

export const maxDuration = 120
const column = z.string().min(1).max(100)
const schema = z.object({ files: z.array(z.object({ name: z.string().min(1).max(120), text: z.string().min(1).max(LIMITS.characters) })).min(1).max(2), join: z.object({ leftKey: column, rightKey: column }).optional(), mapping: z.object({ period: column, metric: column, segments: z.array(column).max(3), amount: column.optional(), rate: column.optional() }), baseline: z.string().min(1).max(120), comparison: z.string().min(1).max(120), question: z.string().trim().min(3).max(1200) })
export async function POST(request: Request) {
  try {
    guard(request, 'detective')
    const input = await readJSON(request, schema)
    const report = analyze(input)
    if (!hasGemini()) return json({ report, narrative: null, aiError: 'Gemini is not configured for this preview. All computed evidence remains available.', model: null })
    try { return json({ report, narrative: await explain(report, input.question, request.signal), aiError: null, model: modelConfig().model }) }
    catch (error) {
      if (request.signal.aborted) throw new RagError('Investigation cancelled.', 499)
      return json({ report, narrative: null, aiError: error instanceof RagError ? error.message.replace('switch to document search', 'review the computed evidence below') : 'The AI explanation could not finish. Your computed evidence is ready; try the explanation again.', model: modelConfig().model })
    }
  } catch (error) { if (error instanceof DataError) return json({ error: error.message }, 400); return errorResponse(error) }
}
