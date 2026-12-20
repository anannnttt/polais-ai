import { useEffect, useState } from "react";

const API_BASE =
  import.meta.env.VITE_API_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

function parseOptions(opts) {
  if (Array.isArray(opts)) return opts;
  if (typeof opts === "string") {
    try {
      const parsed = JSON.parse(opts);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export default function App() {
  const [sessionId, setSessionId] = useState("demo2");
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [lastTopic, setLastTopic] = useState("");
  const [loadingChat, setLoadingChat] = useState(false);

  const [stats, setStats] = useState(null);
  const [progress, setProgress] = useState(null);
  const [tab, setTab] = useState("stats");

  const [quizzes, setQuizzes] = useState([]);
  const [quizTopic, setQuizTopic] = useState("");
  const [selectedAnswers, setSelectedAnswers] = useState({});
  const [feedback, setFeedback] = useState({});
  const [loadingQuiz, setLoadingQuiz] = useState(false);
  const [error, setError] = useState("");

  async function refreshSidebar(sid = sessionId) {
    try {
      const [statsRes, progRes] = await Promise.all([
        fetch(`${API_BASE}/quiz-stats?session_id=${encodeURIComponent(sid)}`),
        fetch(`${API_BASE}/progress`),
      ]);
      if (statsRes.ok) setStats(await statsRes.json());
      if (progRes.ok) setProgress(await progRes.json());
    } catch {
      // Backend down hone par UI crash na ho
    }
  }

  useEffect(() => {
    refreshSidebar(sessionId);
  }, [sessionId]);

  async function handleAsk(e) {
    e.preventDefault();
    const q = question.trim();
    if (!q || loadingChat) return;

    setError("");
    setLoadingChat(true);
    setQuestion("");
    setLastTopic(q);
    setMessages((prev) => [...prev, { role: "user", text: q, topic: q }]);

    try {
      const res = await fetch(`${API_BASE}/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, session_id: sessionId }),
      });
      if (!res.ok) throw new Error(`Backend ${res.status}`);
      const data = await res.json();
      const answer =
        data.answer || data.response || data.reply || JSON.stringify(data);

      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: answer, topic: q },
      ]);
      refreshSidebar(sessionId);
    } catch (err) {
      setError(`Chat failed (${API_BASE}): ${err.message}`);
    } finally {
      setLoadingChat(false);
    }
  }

  async function handleGenerateQuiz(topic) {
    const cleanTopic = (topic || lastTopic).trim();
    if (!cleanTopic || loadingQuiz) return;

    setError("");
    setLoadingQuiz(true);
    setQuizTopic(cleanTopic);
    setSelectedAnswers({});
    setFeedback({});

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);

    try {
      const genRes = await fetch(`${API_BASE}/generate-quiz`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic: cleanTopic, q_type: "mcq", count: 5 }),
        signal: controller.signal,
      });
      if (!genRes.ok) {
        const txt = await genRes.text();
        setError(`generate-quiz ${genRes.status}: ${txt.slice(0, 180)}`);
      }
    } catch (err) {
      setError(
        err.name === "AbortError"
          ? "Quiz generation timed out — purane quizzes load kar raha hoon."
          : `generate-quiz failed: ${err.message}`
      );
    } finally {
      clearTimeout(timer);
    }

    try {
      const listRes = await fetch(`${API_BASE}/quizzes`);
      if (listRes.ok) {
        const listData = await listRes.json();
        const raw = Array.isArray(listData)
          ? listData
          : listData.items || listData.quizzes || [];

        const normalized = raw
          .filter((q) => q && q.id != null)
          .map((q) => ({
            ...q,
            options: parseOptions(q.options_json ?? q.options),
          }));

        const matching = normalized.filter((q) =>
          String(q.topic || "").toLowerCase().includes(cleanTopic.toLowerCase())
        );

        setQuizzes((matching.length ? matching : normalized).slice(0, 5));
      } else {
        setError(`quizzes ${listRes.status}`);
      }
    } finally {
      setLoadingQuiz(false);
      refreshSidebar(sessionId);
    }
  }

  async function handleSubmitAnswer(quizId) {
    const selected = selectedAnswers[quizId];
    if (!selected) return;

    setError("");
    try {
      const res = await fetch(`${API_BASE}/quiz-attempt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          quiz_id: quizId,
          selected_answer: selected,
        }),
      });
      if (!res.ok) throw new Error(`Attempt ${res.status}`);
      const data = await res.json();
      setFeedback((prev) => ({ ...prev, [quizId]: data }));
      refreshSidebar(sessionId);
    } catch (err) {
      setError(`Submit failed: ${err.message}`);
    }
  }

  return (
    <div style={{ display: "flex", minHeight: "100vh", fontFamily: "sans-serif" }}>
      <aside style={{ width: 290, borderRight: "1px solid #ddd", padding: 16 }}>
        <h2 style={{ marginTop: 0 }}>Polaris AI</h2>
        <label style={{ display: "block", fontSize: 12, marginBottom: 4 }}>
          Session ID
        </label>
        <input
          value={sessionId}
          onChange={(e) => setSessionId(e.target.value)}
          style={{ width: "100%", padding: 8, marginBottom: 12 }}
        />

        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <button onClick={() => setTab("stats")}>Stats</button>
          <button onClick={() => setTab("progress")}>Progress</button>
        </div>

        {tab === "stats" ? (
          <div>
            <p>Attempts: {stats?.attempts ?? 0}</p>
            <p>Correct: {stats?.correct ?? 0}</p>
            <p>Accuracy: {stats?.accuracy_pct ?? 0}%</p>
          </div>
        ) : (
          <div style={{ fontSize: 14 }}>
            <p>Docs: {progress?.documents_indexed ?? 0}</p>
            <p>Chunks: {progress?.total_chunks ?? 0}</p>
            <p>Chats: {progress?.total_chats ?? 0}</p>
            <p>Doc-grounded: {progress?.doc_grounded_chats ?? 0}</p>
            <p>Fallback: {progress?.fallback_chats ?? 0}</p>
            <p>Quizzes: {progress?.quizzes_generated ?? 0}</p>
          </div>
        )}
      </aside>

      <main style={{ flex: 1, padding: 20, display: "flex", flexDirection: "column" }}>
        {error && (
          <div style={{ background: "#fee", color: "#900", padding: 10, marginBottom: 12 }}>
            {error}
          </div>
        )}

        <div style={{ flex: 1, overflowY: "auto", marginBottom: 16 }}>
          {messages.map((m, i) => (
            <div key={i} style={{ marginBottom: 14 }}>
              <strong>{m.role === "user" ? "You" : "Polaris"}:</strong>
              <div style={{ whiteSpace: "pre-wrap", marginTop: 4 }}>{m.text}</div>
              {m.role === "assistant" && (
                <button
                  onClick={() => handleGenerateQuiz(m.topic)}
                  style={{ marginTop: 6 }}
                >
                  Test me till this topic
                </button>
              )}
            </div>
          ))}
        </div>

        <form onSubmit={handleAsk} style={{ display: "flex", gap: 8 }}>
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask anything from your PDF/PPTX..."
            style={{ flex: 1, padding: 10 }}
          />
          <button type="submit" disabled={loadingChat}>
            {loadingChat ? "Asking..." : "Send"}
          </button>
        </form>

        {(loadingQuiz || quizzes.length > 0) && (
          <section style={{ marginTop: 20, borderTop: "1px solid #ddd", paddingTop: 14 }}>
            <h3>Quiz: {quizTopic}</h3>
            {loadingQuiz && <p>Generating MCQs...</p>}
            {quizzes.map((q) => {
              const fb = feedback[q.id];
              const opts = parseOptions(q.options_json ?? q.options);
              return (
                <div key={q.id} style={{ marginBottom: 14 }}>
                  <div><strong>{q.question}</strong></div>
                  {opts.map((opt, idx) => (
                    <label key={idx} style={{ display: "block", marginTop: 4 }}>
                      <input
                        type="radio"
                        name={`q-${q.id}`}
                        checked={selectedAnswers[q.id] === opt}
                        onChange={() =>
                          setSelectedAnswers((prev) => ({ ...prev, [q.id]: opt }))
                        }
                      />{" "}
                      {opt}
                    </label>
                  ))}
                  <button
                    onClick={() => handleSubmitAnswer(q.id)}
                    style={{ marginTop: 6 }}
                  >
                    Submit Answer
                  </button>
                  {fb && (
                    <div style={{ marginTop: 4, color: fb.is_correct ? "green" : "crimson" }}>
                      {fb.is_correct ? "Correct" : `Wrong — Answer: ${fb.correct_answer}`}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        )}
      </main>
    </div>
  );
}