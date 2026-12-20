import json
import sqlite3
from pathlib import Path

DB_PATH = Path(__file__).with_name("polaris.db")


def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS documents (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source_name TEXT NOT NULL,
                doc_type TEXT NOT NULL,
                chunks_count INTEGER NOT NULL,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS chat_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                question TEXT NOT NULL,
                answer TEXT NOT NULL,
                mode TEXT NOT NULL,
                used_fallback INTEGER NOT NULL DEFAULT 0,
                sources_json TEXT NOT NULL,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS quiz_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                topic TEXT NOT NULL,
                q_type TEXT NOT NULL,
                question TEXT NOT NULL,
                options_json TEXT NOT NULL,
                answer TEXT NOT NULL,
                explanation TEXT NOT NULL,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS quiz_attempts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL DEFAULT 'default',
                quiz_id INTEGER NOT NULL,
                selected_answer TEXT NOT NULL,
                is_correct INTEGER NOT NULL,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (quiz_id) REFERENCES quiz_items(id)
            );
            
            """
        )


def log_doc(source_name: str, doc_type: str, chunks_count: int):
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO documents (source_name, doc_type, chunks_count) VALUES (?, ?, ?)",
            (source_name, doc_type, chunks_count),
        )


def log_chat(session_id: str, question: str, answer: str, mode: str, used_fallback: bool, sources: list):
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO chat_history
            (session_id, question, answer, mode, used_fallback, sources_json)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (session_id, question, answer, mode, int(used_fallback), json.dumps(sources)),
        )


def save_quiz_items(topic: str, q_type: str, items: list[dict]):
    with get_conn() as conn:
        for it in items:
            conn.execute(
                """
                INSERT INTO quiz_items (topic, q_type, question, options_json, answer, explanation)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    topic,
                    q_type,
                    it.get("question", ""),
                    json.dumps(it.get("options", [])),
                    it.get("answer", ""),
                    it.get("explanation", ""),
                ),
            )

def log_quiz_attempt(session_id: str, quiz_id: int, selected_answer: str, is_correct: bool):
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO quiz_attempts (session_id, quiz_id, selected_answer, is_correct)
            VALUES (?, ?, ?, ?)
            """,
            (session_id, quiz_id, selected_answer, 1 if is_correct else 0),
        )

def log_quiz_attempt(session_id: str, quiz_id: int, selected_answer: str, is_correct: bool):
    with get_conn() as conn:
        conn.execute("CREATE TABLE IF NOT EXISTS quiz_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL DEFAULT \x27default\x27, quiz_id INTEGER NOT NULL, selected_answer TEXT NOT NULL, is_correct INTEGER NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP)")
        conn.execute("INSERT INTO quiz_attempts (session_id, quiz_id, selected_answer, is_correct) VALUES (?, ?, ?, ?)", (session_id, quiz_id, selected_answer, 1 if is_correct else 0))
