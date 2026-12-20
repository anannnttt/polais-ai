"use client"

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react"
import useSWR from "swr"
import {
  ArrowUp,
  BookOpen,
  Check,
  CircleAlert,
  FileText,
  RefreshCw,
  Upload,
  ClipboardList,
  Gauge,
  TrendingUp,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { ThemeToggle } from "@/components/theme-toggle"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Bubble,
  BubbleContent,
} from "@/components/ui/bubble"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import {
  Marker,
  MarkerContent,
} from "@/components/ui/marker"
import {
  Message,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { Spinner } from "@/components/ui/spinner"
import {
  API_BASE_URL,
  HEALTH_URL,
  askQuestion,
  fetchHealth,
  fetchProgress,
  fetchQuizStats,
  generateQuiz,
  getActiveIndexName,
  getChunkCount,
  getHealthLabel,
  ingestPdf,
  submitQuizAttempt,
  type ApiHealth,
  type LearningProgress,
  type QuizAttemptResult,
  type QuizItem,
  type QuizStats,
  type StudySource,
} from "@/lib/polaris-api"

type ThreadMessage = {
  id: string
  role: "user" | "assistant"
  text: string
  sources: StudySource[]
}

type StudyPanelTab = "trace" | "performance" | "progress"
type QuizFeedback = QuizAttemptResult & { selectedAnswer: string }

type StudyWorkspaceProps = {
  initialQuestion: string
  initialUpload: boolean
}

function displayValue(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim()
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return null
}

function metadataEntries(metadata: Record<string, unknown>) {
  const priority = ["source", "file", "filename", "page", "page_number", "chunk_id"]
  const entries = Object.entries(metadata).filter(([key, value]) => {
    const normalizedKey = key.toLowerCase()
    return (
      !["id", "source_id", "chunk_id", "embedding", "vector", "content", "page_content", "text"].includes(normalizedKey) &&
      displayValue(value) !== null
    )
  })

  entries.sort(([left], [right]) => {
    const leftRank = priority.indexOf(left.toLowerCase())
    const rightRank = priority.indexOf(right.toLowerCase())
    return (leftRank === -1 ? 99 : leftRank) - (rightRank === -1 ? 99 : rightRank)
  })

  return entries.slice(0, 6)
}

function renderCitations(
  text: string,
  sources: StudySource[],
  onSelect: (index: number, sources: StudySource[]) => void
): ReactNode[] {
  return text.split(/(\[\d+\])/g).map((part, index) => {
    const match = part.match(/^\[(\d+)\]$/)
    if (!match) return <span key={`${index}-${part}`}>{part}</span>

    const sourceIndex = Number(match[1]) - 1
    if (sourceIndex < 0 || sourceIndex >= sources.length) {
      return <span key={`${index}-${part}`}>{part}</span>
    }

    return (
      <button
        key={`citation-${index}`}
        type="button"
        className="study-citation"
        aria-label={`Show source ${sourceIndex + 1}`}
        onClick={() => onSelect(sourceIndex, sources)}
      >
        {part}
      </button>
    )
  })
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message === "Failed to fetch") {
    return "Could not connect to FastAPI. Check that it is running and allows this preview origin in CORS."
  }
  return error instanceof Error
    ? error.message
    : "The request could not be completed. Please try again."
}

export function StudyWorkspace({
  initialQuestion,
  initialUpload,
}: StudyWorkspaceProps) {
  const {
    data: health,
    error: healthError,
    isLoading: healthLoading,
    mutate: refreshHealth,
  } = useSWR<ApiHealth>(HEALTH_URL, () => fetchHealth(), {
    revalidateOnFocus: true,
    refreshInterval: 30_000,
    shouldRetryOnError: false,
  })
  const [sessionId, setSessionId] = useState("demo2")
  const [activePanel, setActivePanel] = useState<StudyPanelTab>("trace")
  const [lastTopic, setLastTopic] = useState("")
  const [quizOpen, setQuizOpen] = useState(false)
  const [quizItems, setQuizItems] = useState<QuizItem[]>([])
  const [quizSelections, setQuizSelections] = useState<Record<string, string>>({})
  const [quizFeedback, setQuizFeedback] = useState<Record<string, QuizFeedback>>({})
  const [quizLoading, setQuizLoading] = useState(false)
  const [quizError, setQuizError] = useState<string | null>(null)
  const [attemptingQuizId, setAttemptingQuizId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ThreadMessage[]>([])
  const [draft, setDraft] = useState("")
  const [isAsking, setIsAsking] = useState(false)
  const [requestError, setRequestError] = useState<string | null>(null)
  const [displayedSources, setDisplayedSources] = useState<StudySource[]>([])
  const [selectedSource, setSelectedSource] = useState<number | null>(null)
  const [uploadOpen, setUploadOpen] = useState(initialUpload)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [uploadResult, setUploadResult] = useState<{
    indexedChunks: number | null
    totalChunks: number | null
  } | null>(null)
  const askInFlight = useRef(false)
  const lastAutoQuestion = useRef<string | null>(null)
  const activeSessionId = sessionId.trim() || "demo2"
  const {
    data: quizStats,
    error: quizStatsError,
    isLoading: quizStatsLoading,
    mutate: refreshQuizStats,
  } = useSWR<QuizStats>(["quiz-stats", activeSessionId], () => fetchQuizStats(activeSessionId), {
    revalidateOnFocus: false,
  })
  const {
    data: progress,
    error: progressError,
    isLoading: progressLoading,
  } = useSWR<LearningProgress>("polaris-progress", fetchProgress, {
    revalidateOnFocus: false,
  })

  const submitQuestion = useCallback(async (rawQuestion: string) => {
    const question = rawQuestion.trim()
    if (!question || askInFlight.current) return

    askInFlight.current = true
    setIsAsking(true)
    setRequestError(null)
    setDraft("")
    setLastTopic(question)
    setMessages((current) => [
      ...current,
      {
        id: `user-${Date.now()}`,
        role: "user",
        text: question,
        sources: [],
      },
    ])

    try {
      const result = await askQuestion(question, activeSessionId)
      setDisplayedSources(result.sources)
      setSelectedSource(null)
      setMessages((current) => [
        ...current,
        {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          text: result.answer,
          sources: result.sources,
        },
      ])
    } catch (error) {
      setRequestError(errorMessage(error))
    } finally {
      askInFlight.current = false
      setIsAsking(false)
    }
  }, [activeSessionId])

  const startQuiz = async () => {
    const topic = lastTopic.trim()
    if (!topic) {
      setQuizError("Ask a question first so there is a topic to review.")
      setActivePanel("performance")
      return
    }

    setActivePanel("performance")
    setQuizOpen(true)
    setQuizLoading(true)
    setQuizError(null)
    setQuizItems([])
    setQuizSelections({})
    setQuizFeedback({})
    try {
      const items = await generateQuiz(topic)
      setQuizItems(items)
      if (items.length === 0) {
        setQuizError(`No saved quiz questions with IDs were found for “${topic}”.`)
      }
    } catch (error) {
      setQuizError(errorMessage(error))
    } finally {
      setQuizLoading(false)
    }
  }

  const submitAttempt = async (item: QuizItem) => {
    const key = String(item.id)
    const selectedAnswer = quizSelections[key]
    if (!selectedAnswer || quizFeedback[key] || attemptingQuizId) return

    setAttemptingQuizId(key)
    setQuizError(null)
    try {
      const result = await submitQuizAttempt(activeSessionId, item.id, selectedAnswer)
      setQuizFeedback((current) => ({
        ...current,
        [key]: { ...result, selectedAnswer },
      }))
      await refreshQuizStats()
    } catch (error) {
      setQuizError(errorMessage(error))
    } finally {
      setAttemptingQuizId(null)
    }
  }

  useEffect(() => {
    if (!initialQuestion || lastAutoQuestion.current === initialQuestion) return
    lastAutoQuestion.current = initialQuestion
    void submitQuestion(initialQuestion)
  }, [initialQuestion, submitQuestion])

  useEffect(() => {
    if (initialUpload) setUploadOpen(true)
  }, [initialUpload])

  const submitForm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void submitQuestion(draft)
  }

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing &&
      event.keyCode !== 229
    ) {
      event.preventDefault()
      void submitQuestion(draft)
    }
  }

  const selectSource = (index: number, sources: StudySource[]) => {
    setDisplayedSources(sources)
    setSelectedSource(index)
    window.requestAnimationFrame(() => {
      document
        .getElementById(`study-source-${index}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" })
    })
  }

  const handleUpload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setUploadError(null)
    setUploadResult(null)

    if (!selectedFile) {
      setUploadError("Choose a PDF or PowerPoint before starting the upload.")
      return
    }

    setIsUploading(true)
    try {
      const result = await ingestPdf(selectedFile)
      setUploadResult(result)
      setSelectedFile(null)
      await refreshHealth()
    } catch (error) {
      setUploadError(errorMessage(error))
    } finally {
      setIsUploading(false)
    }
  }

  const handleUploadOpenChange = (open: boolean) => {
    setUploadOpen(open)
    if (!open) {
      setUploadError(null)
      setUploadResult(null)
      setSelectedFile(null)
    }
  }

  const indexName = getActiveIndexName(health)
  const chunkCount = getChunkCount(health)
  const healthLabel = getHealthLabel(health)
  const healthState = healthError
    ? "offline"
    : healthLoading
      ? "checking"
      : "online"
  const sourcesWithoutMetadata = displayedSources.some(
    (source) => metadataEntries(source.metadata).length === 0
  )

  return (
    <main className="study-shell">
      <header className="study-topbar">
        <a className="study-wordmark font-sans" href="/" aria-label="Polaris home">
          <span aria-hidden="true">+</span> Polaris
        </a>
        <label className="study-session-control">
          <span>Session ID</span>
          <input
            aria-label="Chat session ID"
            value={sessionId}
            onChange={(event) => setSessionId(event.target.value.slice(0, 80))}
            onBlur={() => {
              if (!sessionId.trim()) setSessionId("demo2")
            }}
            maxLength={80}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <div className={`study-index-badge is-${healthState}`} aria-live="polite">
          <span className="study-status-dot" aria-hidden="true" />
          <span className="study-index-copy">
            <strong>{healthError ? "Backend offline" : indexName}</strong>
            <small>
              {healthLoading
                ? "Checking index…"
                : healthError
                  ? "Waiting for FastAPI"
                  : `${chunkCount ?? "—"} chunks · ${healthLabel}`}
            </small>
          </span>
        </div>
        <ThemeToggle className="study-theme-button" />
        <Button
          type="button"
          className="study-upload-button font-serif"
          onClick={() => setUploadOpen(true)}
        >
          <Upload data-icon="inline-start" />
          Upload Source
        </Button>
      </header>

      <div className="study-workspace">
        <section className="study-chat-column" aria-label="Study conversation">
          <div className="study-intro">
            <p className="study-eyebrow font-mono">Reading desk · {indexName}</p>
            <h1 className="font-serif">
              Ask the book.
              <br />
              <em>Follow the proof.</em>
            </h1>
            <p>Every answer stays close to the page and passage that supports it.</p>
          </div>

          {healthError && (
            <Alert variant="destructive" className="study-inline-alert">
              <CircleAlert />
              <div>
                <AlertTitle>Can&apos;t reach the local index</AlertTitle>
                <AlertDescription>
                  Start FastAPI at {API_BASE_URL} and allow this preview origin in its CORS settings.
                </AlertDescription>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="study-alert-retry"
                onClick={() => void refreshHealth()}
              >
                <RefreshCw data-icon="inline-start" />
                Retry
              </Button>
            </Alert>
          )}

          <div className="study-transcript">
            <MessageScrollerProvider>
              <MessageScroller>
                <MessageScrollerViewport aria-label="Question and answer history">
                  <MessageScrollerContent
                    aria-busy={isAsking}
                    className="study-message-list"
                  >
                    {messages.length === 0 && !isAsking && (
                      <MessageScrollerItem messageId="study-empty">
                        <Empty className="study-empty-state">
                          <EmptyHeader>
                            <EmptyMedia variant="icon">
                              <BookOpen aria-hidden="true" />
                            </EmptyMedia>
                            <EmptyTitle>Start with a question</EmptyTitle>
                            <EmptyDescription>
                              Your PDF&apos;s passages will appear here with citations you can follow.
                            </EmptyDescription>
                          </EmptyHeader>
                          <EmptyContent>
                            {healthError ? (
                              <span className="study-mono-note">The index will appear when the local API is online.</span>
                            ) : (
                              <span className="study-mono-note">
                                {chunkCount ?? 0} passages ready to explore
                              </span>
                            )}
                          </EmptyContent>
                        </Empty>
                      </MessageScrollerItem>
                    )}

                    {messages.map((message) => (
                      <MessageScrollerItem
                        key={message.id}
                        messageId={message.id}
                        scrollAnchor={message.role === "user"}
                        className="study-message-item"
                      >
                        <Message
                          align={message.role === "user" ? "end" : "start"}
                          className={`study-message study-message-${message.role}`}
                        >
                          <MessageContent className="study-message-content">
                            <MessageHeader className="study-message-label">
                              {message.role === "user" ? "You · question" : "Polaris · grounded answer"}
                            </MessageHeader>
                            <Bubble
                              variant={message.role === "user" ? "muted" : "ghost"}
                              className={message.role === "user" ? "study-user-bubble-wrap" : "study-assistant-bubble-wrap"}
                            >
                              <BubbleContent
                                className={message.role === "user" ? "study-user-bubble" : "study-assistant-bubble"}
                              >
                                {message.role === "assistant"
                                  ? renderCitations(message.text, message.sources, selectSource)
                                  : message.text}
                              </BubbleContent>
                            </Bubble>
                            {message.role === "assistant" && (
                              <MessageFooter className="study-message-footer">
                                {message.sources.length > 0 && (
                                  <span>
                                    {message.sources.length} source{message.sources.length === 1 ? "" : "s"} · select a citation to trace it
                                  </span>
                                )}
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="study-quiz-trigger"
                                  onClick={() => void startQuiz()}
                                  disabled={!lastTopic || quizLoading}
                                >
                                  <ClipboardList data-icon="inline-start" />
                                  Test me till this topic
                                </Button>
                              </MessageFooter>
                            )}
                          </MessageContent>
                        </Message>
                      </MessageScrollerItem>
                    ))}

                    {isAsking && (
                      <MessageScrollerItem messageId="study-loading">
                        <Marker role="status" className="study-loading-marker">
                          <Spinner />
                          <MarkerContent>Following the passages…</MarkerContent>
                        </Marker>
                      </MessageScrollerItem>
                    )}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            </MessageScrollerProvider>
          </div>

          {requestError && (
            <Alert variant="destructive" className="study-request-alert">
              <CircleAlert />
              <AlertDescription>{requestError}</AlertDescription>
            </Alert>
          )}

          <form className="study-composer" onSubmit={submitForm}>
            <label className="sr-only" htmlFor="study-question-input">
              Ask a question about your source
            </label>
            <InputGroup className="study-composer-group">
              <InputGroupTextarea
                id="study-question-input"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={handleComposerKeyDown}
                placeholder="Ask something about your reading…"
                rows={2}
                maxLength={2000}
                aria-label="Ask a question about your source"
                disabled={isAsking}
              />
              <InputGroupAddon align="block-end" className="study-composer-footer">
                <span className="study-composer-hint">Enter to send · Shift + Enter for a new line</span>
                <InputGroupButton
                  type="submit"
                  variant="default"
                  size="sm"
                  disabled={!draft.trim() || isAsking}
                  className="study-send-button"
                  aria-label="Send question"
                >
                  {isAsking ? <Spinner /> : <ArrowUp data-icon="inline-start" />}
                  Send
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </form>
        </section>

        <aside className="study-source-panel" aria-label="Study insights">
          <div className="study-source-heading">
            <div>
              <p className="study-eyebrow font-mono">Study desk</p>
              <h2>{activePanel === "trace" ? "Reading trace" : activePanel === "performance" ? "Performance" : "Progress"}</h2>
            </div>
            {activePanel === "trace" && (
              <span className="study-source-count">
                {displayedSources.length.toString().padStart(2, "0")} sources
              </span>
            )}
          </div>
          <div className="study-insight-tabs" role="tablist" aria-label="Study panels">
            <button type="button" role="tab" aria-selected={activePanel === "trace"} onClick={() => setActivePanel("trace")}>
              <FileText aria-hidden="true" /> Trace
            </button>
            <button type="button" role="tab" aria-selected={activePanel === "performance"} onClick={() => setActivePanel("performance")}>
              <Gauge aria-hidden="true" /> Performance
            </button>
            <button type="button" role="tab" aria-selected={activePanel === "progress"} onClick={() => setActivePanel("progress")}>
              <TrendingUp aria-hidden="true" /> Progress
            </button>
          </div>
          {activePanel === "trace" && <>
          {sourcesWithoutMetadata && (
            <p className="study-metadata-note">
              Some passages arrived without metadata. Their content is still available below.
            </p>
          )}
          <div className="study-source-list" aria-live="polite">
            {displayedSources.length === 0 ? (
              <Empty className="study-sources-empty">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <FileText aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyTitle>No passages traced yet</EmptyTitle>
                  <EmptyDescription>
                    Ask a question to see its supporting pages and chunks here.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              displayedSources.map((source, index) => {
                const entries = metadataEntries(source.metadata)
                return (
                  <article
                    id={`study-source-${index}`}
                    key={`${source.id}-${index}`}
                    className={`study-source-card${selectedSource === index ? " is-selected" : ""}`}
                    data-selected={selectedSource === index}
                  >
                    <div className="study-source-card-heading">
                      <span className="study-source-number">[{index + 1}]</span>
                      <div>
                        <h3>Source {index + 1}</h3>
                        <small>{source.id}</small>
                      </div>
                    </div>
                    {entries.length > 0 ? (
                      <dl className="study-source-metadata">
                        {entries.map(([key, value]) => (
                          <div key={key}>
                            <dt>{key.replaceAll("_", " ")}</dt>
                            <dd>{displayValue(value)}</dd>
                          </div>
                        ))}
                      </dl>
                    ) : (
                      <p className="study-source-no-metadata">Metadata unavailable</p>
                    )}
                    <details className="study-source-details">
                      <summary>Open passage</summary>
                      <p>{source.content || "No chunk content was returned for this source."}</p>
                    </details>
                  </article>
                )
              })
            )}
          </div>
          <div className="study-trace-footnote">
            <span className="study-trace-spark" aria-hidden="true" />
            <span>Grounded in your active index</span>
          </div>
          </>}
          {activePanel === "performance" && (
            <div className="study-data-panel" role="tabpanel">
              <p className="study-panel-caption">Session · {activeSessionId}</p>
              {quizStatsError ? (
                <Alert variant="destructive" className="study-panel-alert">
                  <CircleAlert />
                  <AlertDescription>{errorMessage(quizStatsError)}</AlertDescription>
                </Alert>
              ) : quizStatsLoading ? (
                <div className="study-panel-loading" role="status"><Spinner /> Loading performance…</div>
              ) : (
                <div className="study-stat-grid">
                  <article className="study-stat-card"><span>Attempts</span><strong>{quizStats?.attempts ?? 0}</strong></article>
                  <article className="study-stat-card"><span>Correct</span><strong>{quizStats?.correct ?? 0}</strong></article>
                  <article className="study-stat-card"><span>Accuracy</span><strong>{quizStats?.accuracyPct ?? 0}%</strong></article>
                </div>
              )}
              <div className="study-quiz-prompt">
                <p className="study-eyebrow font-mono">CURRENT TOPIC</p>
                <h3>{lastTopic || "Ask a question to set a topic"}</h3>
                <Button type="button" onClick={() => void startQuiz()} disabled={!lastTopic || quizLoading}>
                  {quizLoading ? <Spinner data-icon="inline-start" /> : <ClipboardList data-icon="inline-start" />}
                  Test me till this topic
                </Button>
                {quizError && !quizOpen && <p className="study-panel-error" role="alert">{quizError}</p>}
              </div>
            </div>
          )}
          {activePanel === "progress" && (
            <div className="study-data-panel" role="tabpanel">
              {progressError ? (
                <Alert variant="destructive" className="study-panel-alert">
                  <CircleAlert />
                  <AlertDescription>{errorMessage(progressError)}</AlertDescription>
                </Alert>
              ) : progressLoading ? (
                <div className="study-panel-loading" role="status"><Spinner /> Loading progress…</div>
              ) : (
                <>
                  <dl className="study-progress-list">
                    <div><dt>Documents indexed</dt><dd>{progress?.documentsIndexed ?? 0}</dd></div>
                    <div><dt>Total chunks</dt><dd>{progress?.totalChunks ?? 0}</dd></div>
                    <div><dt>Total chats</dt><dd>{progress?.totalChats ?? 0}</dd></div>
                    <div><dt>Document-grounded chats</dt><dd>{progress?.docGroundedChats ?? 0}</dd></div>
                    <div><dt>Fallback chats</dt><dd>{progress?.fallbackChats ?? 0}</dd></div>
                    <div><dt>Quizzes generated</dt><dd>{progress?.quizzesGenerated ?? 0}</dd></div>
                  </dl>
                  <section className="study-topics-list" aria-labelledby="study-topics-heading">
                    <h3 id="study-topics-heading">Quiz topics</h3>
                    {progress?.quizTopics.length ? (
                      <ul>{progress.quizTopics.map((topic, index) => <li key={`${topic}-${index}`}>{topic}</li>)}</ul>
                    ) : <p>No quiz topics recorded yet.</p>}
                  </section>
                </>
              )}
            </div>
          )}
        </aside>
      </div>

      <Dialog open={quizOpen} onOpenChange={setQuizOpen}>
        <DialogContent className="study-quiz-dialog">
          <DialogHeader>
            <DialogTitle>Test your understanding</DialogTitle>
            <DialogDescription>
              Five questions based on: {lastTopic || "your latest topic"}
            </DialogDescription>
          </DialogHeader>
          <div className="study-quiz-content">
            {quizLoading ? (
              <div className="study-panel-loading" role="status"><Spinner /> Generating your quiz…</div>
            ) : quizItems.length === 0 ? (
              quizError ? (
                <Alert variant="destructive" className="study-panel-alert">
                  <CircleAlert />
                  <AlertDescription>{quizError}</AlertDescription>
                </Alert>
              ) : null
            ) : (
              <div className="study-quiz-list">
                {quizError && (
                  <Alert variant="destructive" className="study-panel-alert">
                    <CircleAlert />
                    <AlertDescription>{quizError}</AlertDescription>
                  </Alert>
                )}
                {quizItems.map((item, index) => {
                  const key = String(item.id)
                  const feedback = quizFeedback[key]
                  const rawItem = item as QuizItem & { choices?: Array<string | { text?: string; label?: string }> }
                  const options = (Array.isArray(rawItem.options) ? rawItem.options : rawItem.choices ?? []) as Array<
                    string | { text?: string; label?: string }
                  >
                  return (
                    <fieldset className="study-quiz-question" key={key}>
                      <legend><span>Question {index + 1}</span>{item.question}</legend>
                      <div className="study-quiz-options">
                        {options.map((rawOption, optionIndex) => {
                          const option =
                            typeof rawOption === "string"
                              ? rawOption
                              : rawOption?.text ?? rawOption?.label ?? ""
                          const optionId = `quiz-${key}-${optionIndex}`
                          return (
                            <label className="study-quiz-option" htmlFor={optionId} key={`${option}-${optionIndex}`}>
                              <input
                                id={optionId}
                                type="radio"
                                name={`quiz-${key}`}
                                value={option}
                                checked={quizSelections[key] === option}
                                onChange={() => setQuizSelections((current) => ({ ...current, [key]: option }))}
                                disabled={Boolean(feedback)}
                              />
                              <span>{option}</span>
                            </label>
                          )
                        })}
                      </div>
                      {feedback ? (
                        <div className={`study-quiz-feedback ${feedback.isCorrect ? "is-correct" : "is-incorrect"}`} role="status">
                          <strong>{feedback.isCorrect ? "Correct" : "Not quite"}</strong>
                          <span>Correct answer: {feedback.correctAnswer}</span>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void submitAttempt(item)}
                          disabled={!quizSelections[key] || attemptingQuizId !== null}
                        >
                          {attemptingQuizId === key ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
                          Submit Answer
                        </Button>
                      )}
                    </fieldset>
                  )
                })}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={uploadOpen} onOpenChange={handleUploadOpenChange}>
        <DialogContent className="study-upload-dialog">
          <DialogHeader>
            <DialogTitle>Upload a PDF or PowerPoint</DialogTitle>
            <DialogDescription>
              Polaris indexes the source so answers can point back to its passages.
            </DialogDescription>
          </DialogHeader>
          <form className="study-upload-form" onSubmit={handleUpload}>
            <label className="study-file-picker" htmlFor="study-source-file">
              <Upload aria-hidden="true" />
              <span>{selectedFile ? selectedFile.name : "Choose a PDF or PowerPoint"}</span>
              <small>{selectedFile ? `${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB` : "PDF, PPT, or PPTX files"}</small>
            </label>
            <input
              id="study-source-file"
              className="sr-only"
              type="file"
              accept=".pdf,.ppt,.pptx,application/pdf,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation"
              onChange={(event) => {
                setSelectedFile(event.target.files?.[0] ?? null)
                setUploadError(null)
                setUploadResult(null)
              }}
            />
            {uploadError && (
              <Alert variant="destructive" className="study-upload-alert">
                <CircleAlert />
                <AlertDescription>{uploadError}</AlertDescription>
              </Alert>
            )}
            {uploadResult && (
              <Alert className="study-upload-success">
                <Check />
                <AlertDescription>
                  Indexed {uploadResult.indexedChunks ?? "—"} chunks · {uploadResult.totalChunks ?? "—"} total chunks.
                </AlertDescription>
              </Alert>
            )}
            <DialogFooter className="study-upload-actions">
              <Button type="button" variant="ghost" onClick={() => handleUploadOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!selectedFile || isUploading}>
                {isUploading ? <Spinner data-icon="inline-start" /> : <Upload data-icon="inline-start" />}
                {isUploading ? "Indexing…" : "Upload and index"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  )
}