import time
import io
import json
import os
import re
import shutil
import fitz
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from google import genai
from google.genai import types
from langchain_text_splitters import RecursiveCharacterTextSplitter
from pydantic import BaseModel
from db import get_conn, init_db, log_chat, log_doc, save_quiz_items
from rag_backend import ask_polaris_with_mode, retriever, vector_store
from db import get_conn, log_quiz_attempt
from google.genai.errors import ClientError, ServerError

app = FastAPI(title="Polaris AI API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_gemini_client = None


def get_gemini_client():
    global _gemini_client
    if _gemini_client is None:
        api_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
        _gemini_client = genai.Client(api_key=api_key) if api_key else genai.Client()
    return _gemini_client


@app.on_event("startup")
def on_startup():
    init_db()


class AskRequest(BaseModel):
    question: str
    session_id: str = "default"
    mode: str = "strict_doc"  # "strict_doc" | "hybrid_fallback"


class QuizRequest(BaseModel):
    topic: str
    q_type: str = "mcq"  # "mcq" | "short" | "viva"
    count: int = 5


@app.get("/health")
def health():
    return {"status": "ok", "chunks": vector_store._collection.count()}


@app.post("/ask")
def ask_endpoint(req: AskRequest):
    if not req.question.strip():
        raise HTTPException(status_code=400, detail="Question cannot be empty")
    mode = req.mode if req.mode in ("strict_doc", "hybrid_fallback") else "strict_doc"
    try:
        res = ask_polaris_with_mode(req.question, mode=mode)
        log_chat(
            session_id=req.session_id,
            question=req.question,
            answer=res["answer"],
            mode=res["mode"],
            used_fallback=res["used_fallback"],
            sources=res["sources"],
        )
        return res
    except Exception as e:
        raise HTTPException(status_code=503, detail=str(e))


@app.post("/ingest")
async def ingest_pdf(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files allowed")
    temp_path = f"./temp_{file.filename}"
    try:
        with open(temp_path, "wb") as f:
            shutil.copyfileobj(file.file, f)

        doc = fitz.open(temp_path)
        splitter = RecursiveCharacterTextSplitter(chunk_size=500, chunk_overlap=50)
        chunks = []
        for i, page in enumerate(doc):
            text = page.get_text()
            if text.strip():
                docs = splitter.create_documents(
                    [text], metadatas=[{"source": file.filename, "page": i + 1, "type": "pdf"}]
                )
                chunks.extend(docs)
        doc.close()

        if chunks:
            vector_store.add_documents(chunks)
            log_doc(file.filename, "pdf", len(chunks))

        return {
            "indexed_chunks": len(chunks),
            "total_chunks": vector_store._collection.count(),
        }
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)


@app.post("/ingest-image")
async def ingest_image(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
        raise HTTPException(status_code=400, detail="Only PNG, JPG, JPEG, WEBP allowed")

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Empty image")

    mime = "image/png" if file.filename.lower().endswith(".png") else "image/jpeg"
    client = get_gemini_client()
    ocr_resp = client.models.generate_content(
        model="gemini-3.5-flash-lite",
        contents=[
            types.Part.from_bytes(data=raw_bytes, mime_type=mime),
            "Extract all readable text from this study note/image accurately. Preserve headings and formulas. Output plain text only.",
        ],
    )
    extracted_text = (ocr_resp.text or "").strip()
    if not extracted_text:
        raise HTTPException(status_code=422, detail="OCR could not extract readable text")

    splitter = RecursiveCharacterTextSplitter(chunk_size=500, chunk_overlap=50)
    chunks = splitter.create_documents(
        [extracted_text], metadatas=[{"source": file.filename, "type": "ocr"}]
    )
    vector_store.add_documents(chunks)
    log_doc(file.filename, "ocr", len(chunks))

    return {
        "source": file.filename,
        "extracted_chars": len(extracted_text),
        "indexed_chunks": len(chunks),
        "total_chunks": vector_store._collection.count(),
    }


@app.post("/generate-quiz")
def generate_quiz(req: QuizRequest):
    count = max(1, min(req.count, 30))
    docs = retriever.invoke(req.topic)
    context = "\n\n".join(d.page_content[:600] for d in docs[:4])
    

    prompt = f"""Generate {count} {req.q_type} study questions on "{req.topic}".
Use the context if relevant; if context is empty or unrelated, use standard B.Tech CS-AIML syllabus knowledge.
Return ONLY a JSON array of objects with keys:
- "question": string
- "options": list of strings (for mcq, else [])
- "answer": string
- "explanation": string

Context:
{context}
"""
    client = get_gemini_client()
    
    models_to_try = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.5-flash"]
    resp = None
    last_err = None

    for model_name in models_to_try:
        for attempt in range(3):
            try:
                resp = client.models.generate_content(model=model_name, contents=prompt)
                break
            except ServerError as e:
                last_err = e
                time.sleep(1.5 * (attempt + 1))
            except ClientError as e:
                last_err = e
                break
        if resp is not None:
            break

    if resp is None:
        raise HTTPException(status_code=503, detail=f"Gemini busy right now: {last_err}")
    raw = (resp.text or "").strip()
    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.MULTILINE)

    try:
        items = json.loads(raw)
        if not isinstance(items, list):
            raise ValueError("Expected JSON list")
    except Exception:
        items = [{"question": raw, "options": [], "answer": "", "explanation": ""}]

    save_quiz_items(req.topic, req.q_type, items)
    return {"topic": req.topic, "q_type": req.q_type, "count": len(items), "items": items}


@app.get("/history")
def get_history(session_id: str = "default", limit: int = 20):
    with get_conn() as conn:
        chats = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM chat_history WHERE session_id = ? ORDER BY id DESC LIMIT ?",
                (session_id, limit),
            )
        ]
        docs = [dict(r) for r in conn.execute("SELECT * FROM documents ORDER BY id DESC LIMIT 20")]
    return {"chats": chats, "documents": docs}


@app.get("/quizzes")
def get_quizzes(limit: int = 30):
    with get_conn() as conn:
        rows = [
            dict(r)
            for r in conn.execute("SELECT * FROM quiz_items ORDER BY id DESC LIMIT ?", (limit,))
        ]
    return {"items": rows}

@app.get("/progress")
def get_progress(session_id: str | None = None):
    with get_conn() as conn:
        docs_count = conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0]
        total_chunks = conn.execute("SELECT COALESCE(SUM(chunks_count), 0) FROM documents").fetchone()[0]
        quiz_count = conn.execute("SELECT COUNT(*) FROM quiz_items").fetchone()[0]

        if session_id:
            chat_row = conn.execute(
                """
                SELECT
                    COUNT(*) AS total_chats,
                    COALESCE(SUM(used_fallback), 0) AS fallback_chats,
                    MAX(created_at) AS last_active
                FROM chat_history WHERE session_id = ?
                """,
                (session_id,),
            ).fetchone()
        else:
            chat_row = conn.execute(
                """
                SELECT
                    COUNT(*) AS total_chats,
                    COALESCE(SUM(used_fallback), 0) AS fallback_chats,
                    MAX(created_at) AS last_active
                FROM chat_history
                """
            ).fetchone()

        topics = [
            dict(r)
            for r in conn.execute(
                "SELECT topic, COUNT(*) AS questions FROM quiz_items GROUP BY topic ORDER BY questions DESC"
            )
        ]

    return {
        "session_id": session_id or "all",
        "documents_indexed": docs_count,
        "total_chunks": total_chunks,
        "total_chats": chat_row["total_chats"],
        "fallback_chats": chat_row["fallback_chats"],
        "doc_grounded_chats": chat_row["total_chats"] - chat_row["fallback_chats"],
        "quizzes_generated": quiz_count,
        "quiz_topics": topics,
        "last_active": chat_row["last_active"],
    }

class QuizAttemptRequest(BaseModel):
    session_id: str = "default"
    quiz_id: int
    selected_answer: str


@app.post("/quiz-attempt")
def submit_quiz_attempt(req: QuizAttemptRequest):
    with get_conn() as conn:
        row = conn.execute(
            "SELECT id, topic, answer FROM quiz_items WHERE id = ?",
            (req.quiz_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Quiz item not found")

    is_correct = req.selected_answer.strip().lower() == (row["answer"] or "").strip().lower()
    log_quiz_attempt(req.session_id, req.quiz_id, req.selected_answer, is_correct)
    return {
        "quiz_id": req.quiz_id,
        "topic": row["topic"],
        "is_correct": is_correct,
        "correct_answer": row["answer"],
    }


@app.get("/quiz-stats")
def get_quiz_stats(session_id: str | None = None):
    with get_conn() as conn:
        if session_id:
            row = conn.execute(
                """
                SELECT
                    COUNT(*) AS attempts,
                    COALESCE(SUM(is_correct), 0) AS correct
                FROM quiz_attempts WHERE session_id = ?
                """,
                (session_id,),
            ).fetchone()
        else:
            row = conn.execute(
                "SELECT COUNT(*) AS attempts, COALESCE(SUM(is_correct), 0) AS correct FROM quiz_attempts"
            ).fetchone()

    attempts = row["attempts"]
    correct = row["correct"]
    accuracy = round((correct / attempts) * 100, 1) if attempts else 0.0
    return {"attempts": attempts, "correct": correct, "accuracy_pct": accuracy}


class QuizAttemptRequest(BaseModel):
    session_id: str = "default"
    quiz_id: int
    selected_answer: str


@app.post("/quiz-attempt")
def submit_quiz_attempt(req: QuizAttemptRequest):
    with get_conn() as conn:
        row = conn.execute("SELECT id, topic, answer FROM quiz_items WHERE id = ?", (req.quiz_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Quiz item not found")

    is_correct = req.selected_answer.strip().lower() == (row["answer"] or "").strip().lower()
    log_quiz_attempt(req.session_id, req.quiz_id, req.selected_answer, is_correct)
    return {"quiz_id": req.quiz_id, "topic": row["topic"], "is_correct": is_correct, "correct_answer": row["answer"]}


@app.get("/quiz-stats")
def get_quiz_stats(session_id: str | None = None):
    with get_conn() as conn:
        if session_id:
            row = conn.execute(
                "SELECT COUNT(*) AS attempts, COALESCE(SUM(is_correct), 0) AS correct FROM quiz_attempts WHERE session_id = ?",
                (session_id,),
            ).fetchone()
        else:
            row = conn.execute("SELECT COUNT(*) AS attempts, COALESCE(SUM(is_correct), 0) AS correct FROM quiz_attempts").fetchone()

    attempts, correct = row["attempts"], row["correct"]
    return {"attempts": attempts, "correct": correct, "accuracy_pct": round((correct / attempts) * 100, 1) if attempts else 0.0}