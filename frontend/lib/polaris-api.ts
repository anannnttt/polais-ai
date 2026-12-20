export const API_BASE_URL = (process.env.NEXT_PUBLIC_POLARIS_API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "")
export const HEALTH_URL = `${API_BASE_URL}/health`

export type ApiHealth = Record<string, unknown>

export type StudySource = {
  id: string
  metadata: Record<string, unknown>
  content: string
}

export type AskResult = {
  answer: string
  sources: StudySource[]
}

export type IngestResult = {
  indexedChunks: number | null
  totalChunks: number | null
}

export type QuizItem = {
  id: string | number
  topic: string
  question: string
  options: string[]
}

export type QuizAttemptResult = {
  isCorrect: boolean
  correctAnswer: string
}

export type QuizStats = {
  attempts: number
  correct: number
  accuracyPct: number
}

export type LearningProgress = {
  documentsIndexed: number
  totalChunks: number
  totalChats: number
  docGroundedChats: number
  fallbackChats: number
  quizzesGenerated: number
  quizTopics: string[]
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function readString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim()
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const record = value as Record<string, unknown>
      const nested = readString(record.text, record.label, record.value, record.option, record.title)
      if (nested) return nested
    }
  }
  return null
}

async function readResponse(response: Response): Promise<unknown> {
  const text = await response.text()
  let payload: unknown = null

  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = text
    }
  }

  if (!response.ok) {
    const body = asRecord(payload)
    const message = readString(body.detail, body.message, body.error)
    throw new Error(
      response.status === 503
        ? `Service unavailable (503): ${message ?? "The backend is temporarily unavailable."}`
        : message ?? `Request failed (${response.status})`
    )
  }

  return payload
}

export async function fetchHealth(): Promise<ApiHealth> {
  const response = await fetch(HEALTH_URL, { cache: "no-store" })
  return asRecord(await readResponse(response))
}

export function getActiveIndexName(health?: ApiHealth): string {
  if (!health) return "No active PDF"
  const document = asRecord(health.document)
  const index = asRecord(health.index)
  const activePdf = asRecord(health.active_pdf)

  return (
    readString(
      health.active_pdf,
      activePdf.filename,
      activePdf.name,
      health.active_index,
      health.filename,
      health.pdf_name,
      health.active_pdf_name,
      health.current_pdf,
      health.pdf,
      health.document_name,
      document.filename,
      document.name,
      index.filename,
      index.name
    ) ?? "No active PDF"
  )
}

export function getChunkCount(health?: ApiHealth): number | null {
  if (!health) return null
  const index = asRecord(health.index)
  const value =
    health.chunk_count ??
    health.total_chunks ??
    health.indexed_chunks ??
    health.chunks_count ??
    health.totalChunks ??
    health.chunks ??
    index.chunk_count ??
    index.total_chunks

  const count = typeof value === "number" ? value : Number(value)
  return Number.isFinite(count) && count >= 0 ? count : null
}

export function getHealthLabel(health?: ApiHealth): string {
  if (!health) return "Connected"
  return readString(health.status, health.state, health.health) ?? "Connected"
}

export function normalizeAskResult(payload: unknown): AskResult {
  const body = asRecord(payload)
  const answerValue = body.answer ?? body.response ?? body.message ?? body.output
  const answerRecord = asRecord(answerValue)
  const answer =
    readString(answerValue, answerRecord.text, answerRecord.content) ??
    (typeof payload === "string" ? payload.trim() : "")

  if (!answer) {
    throw new Error("The backend response did not include an answer.")
  }

  const rawSources =
    body.sources ??
    body.retrieved_sources ??
    body.source_documents ??
    body.documents ??
    body.chunks
  const sources = Array.isArray(rawSources)
    ? rawSources.map((rawSource, index) => {
        const source = asRecord(rawSource)
        const nestedMetadata = asRecord(source.metadata)
        const metadata = Object.keys(nestedMetadata).length
          ? nestedMetadata
          : Object.fromEntries(
              Object.entries(source).filter(
                ([key]) =>
                  !["id", "source_id", "chunk_id", "content", "text", "page_content", "chunk_content", "embedding"].includes(
                    key.toLowerCase()
                  )
              )
            )

        return {
          id:
            readString(
              source.id,
              source.chunk_id,
              source.source_id,
              nestedMetadata.id,
              nestedMetadata.chunk_id
            ) ?? `source-${index + 1}`,
          metadata,
          content:
            readString(
              source.content,
              source.text,
              source.page_content,
              source.chunk_content,
              nestedMetadata.content
            ) ?? "",
        }
      })
    : []

  return { answer, sources }
}

export async function askQuestion(
  question: string,
  sessionId = "demo2"
): Promise<AskResult> {
  const response = await fetch(`${API_BASE_URL}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, session_id: sessionId }),
  })

  return normalizeAskResult(await readResponse(response))
}

function numberValue(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function parseJsonArray(value: string): unknown[] {
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function stringList(value: unknown): string[] {
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!trimmed) return []
    if (trimmed.startsWith("[")) {
      return parseJsonArray(trimmed)
        .map((item) => readString(item))
        .filter((item): item is string => item !== null)
    }
    return [trimmed]
  }
  if (Array.isArray(value)) {
    return value.map((item) => readString(item)).filter((item): item is string => item !== null)
  }
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>)
      .map((item) => readString(item))
      .filter((item): item is string => item !== null)
  }
  return []
}

function quizList(payload: unknown, fallbackTopic = ""): QuizItem[] {
  const body = asRecord(payload)
  const rawItems = Array.isArray(payload)
    ? payload
    : body.quizzes ?? body.items ?? body.results ?? body.data
  if (!Array.isArray(rawItems)) return []

  return rawItems.flatMap((rawItem, index) => {
    const item = asRecord(rawItem)
    const id = item.id ?? item.question_id ?? `${fallbackTopic || "quiz"}-${index}`
    const topic = readString(item.topic, item.topic_name, item.subject) ?? fallbackTopic
    const question = readString(item.question, item.prompt, item.text) ?? ""
    const rawOptions =
      item.options ?? item.choices ?? item.mcq_options ?? item.options_json
    const options = stringList(rawOptions)
    if ((typeof id !== "string" && typeof id !== "number") || !question) return []
    return [{ id, topic, question, options }]
  })
}

export async function generateQuiz(topic: string): Promise<QuizItem[]> {
  const generated = await fetch(`${API_BASE_URL}/generate-quiz`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic, q_type: "mcq", count: 5 }),
  })
  const generatedPayload = await readResponse(generated)

  const response = await fetch(`${API_BASE_URL}/quizzes`, { cache: "no-store" })
  const items = quizList(await readResponse(response), topic)
  const normalizedTopic = topic.trim().toLocaleLowerCase()
  const matched = items
    .filter((item) => item.topic.trim().toLocaleLowerCase() === normalizedTopic)
    .slice(-5)

  if (matched.length > 0 && matched.some((item) => item.options.length > 0)) {
    return matched
  }

  const directItems = quizList(generatedPayload, topic).slice(-5)
  return directItems.length > 0 ? directItems : matched
}

export async function submitQuizAttempt(
  sessionId: string,
  quizId: string | number,
  selectedAnswer: string
): Promise<QuizAttemptResult> {
  const response = await fetch(`${API_BASE_URL}/quiz-attempt`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      session_id: sessionId,
      quiz_id: quizId,
      selected_answer: selectedAnswer,
    }),
  })
  const payload = asRecord(await readResponse(response))
  return {
    isCorrect: Boolean(payload.is_correct ?? payload.isCorrect),
    correctAnswer:
      readString(payload.correct_answer, payload.correctAnswer, payload.answer) ?? "Not provided",
  }
}

export async function fetchQuizStats(sessionId: string): Promise<QuizStats> {
  const response = await fetch(
    `${API_BASE_URL}/quiz-stats?session_id=${encodeURIComponent(sessionId)}`,
    { cache: "no-store" }
  )
  const payload = asRecord(await readResponse(response))
  return {
    attempts: numberValue(payload.attempts),
    correct: numberValue(payload.correct),
    accuracyPct: numberValue(payload.accuracy_pct ?? payload.accuracyPct),
  }
}

export async function fetchProgress(): Promise<LearningProgress> {
  const response = await fetch(`${API_BASE_URL}/progress`, { cache: "no-store" })
  const payload = asRecord(await readResponse(response))
  return {
    documentsIndexed: numberValue(payload.documents_indexed),
    totalChunks: numberValue(payload.total_chunks),
    totalChats: numberValue(payload.total_chats),
    docGroundedChats: numberValue(payload.doc_grounded_chats),
    fallbackChats: numberValue(payload.fallback_chats),
    quizzesGenerated: numberValue(payload.quizzes_generated),
    quizTopics: stringList(payload.quiz_topics),
  }
}

export async function ingestPdf(file: File): Promise<IngestResult> {
  const formData = new FormData()
  formData.append("file", file)

  const response = await fetch(`${API_BASE_URL}/ingest`, {
    method: "POST",
    body: formData,
  })
  const payload = asRecord(await readResponse(response))
  const indexed =
    payload.indexed_chunks ?? payload.indexedChunks ?? payload.added_chunks
  const total = payload.total_chunks ?? payload.totalChunks ?? payload.chunk_count
  const indexedChunks = indexed === undefined ? null : Number(indexed)
  const totalChunks = total === undefined ? null : Number(total)

  return {
    indexedChunks:
      typeof indexedChunks === "number" && Number.isFinite(indexedChunks)
        ? indexedChunks
        : null,
    totalChunks:
      typeof totalChunks === "number" && Number.isFinite(totalChunks)
        ? totalChunks
        : null,
  }
}