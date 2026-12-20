import os
from dotenv import load_dotenv
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_chroma import Chroma

load_dotenv()

# Ek baar load karke memory mein rakh (har question pe reload na ho)
embeddings = HuggingFaceEmbeddings(model_name="all-MiniLM-L6-v2")
vector_store = Chroma(
    persist_directory="./chroma_db",
    embedding_function=embeddings
)
retriever = vector_store.as_retriever(
    search_type="mmr",
    search_kwargs={"k": 4, "fetch_k": 12}
)

llm = ChatGoogleGenerativeAI(
    model="gemini-3.5-flash-lite",  # 503 aaye toh isko fallback pe rakh
    temperature=0.3
)

def ask_polaris(question: str):
        retrieved_docs = retriever.invoke(question)

        context_text = "\n\n".join(
            [f"[{i+1}] {d.page_content}" for i, d in enumerate(retrieved_docs)]
        )

        prompt = f"""You are Polaris AI, a concise and clear study tutor.
            Answer the question using ONLY the context below. Cite sources inline as [1], [2], etc.
            If relevant info is in the context, answer from it and cite the source.
            If the context doesn't have enough relevant info, start with:
            "Can't find relevant info in the provided source."
            Then answer clearly from general knowledge and end with:
            [Fallback: General Knowledge — not from uploaded docs]

    Context:
    {context_text}

    Question: {question}
    """
        response = llm.invoke(prompt)

        # <-- YAHAN LAGANA HAI
        content = response.content
        if isinstance(content, list):
            answer_text = "".join(
                block.get("text", "") if isinstance(block, dict) else str(block)
                for block in content
            )
        else:
            answer_text = str(content)

        sources = [
            {
                "id": i + 1,
                "content": d.page_content,
                "metadata": d.metadata
            }
            for i, d in enumerate(retrieved_docs)
        ]

        return {
            "answer": answer_text,
            "sources": sources
        }
def ask_polaris_with_mode(question: str, mode: str = "strict_doc"):
    retrieved_docs = retriever.invoke(question)
    sources = [
        {"id": i + 1, "content": d.page_content, "metadata": d.metadata}
        for i, d in enumerate(retrieved_docs)
    ]

    if mode == "strict_doc":
        res = ask_polaris(question)
        res["mode"] = "strict_doc"
        res["used_fallback"] = False
        return res

    # hybrid_fallback: try strict RAG first; if it abstains or has no chunks, use general LLM
    res = ask_polaris(question)
    answer = (res.get("answer") or "").strip()
    abstained = (not retrieved_docs) or ("can't find relevant info" in answer.lower())

    if not abstained:
        res["mode"] = "hybrid_fallback"
        res["used_fallback"] = False
        return res

    fallback_prompt = f"""You are Polaris AI, a strict study tutor open to all subjects and levels.
Rule 1: Answer only questions related to studying, learning, academics, homework, exam prep, research, or technical skills.
Rule 2: If a question is off-topic (entertainment, gossip, politics, shopping, casual chat, personal life advice, etc.), do not answer it. Reply only: "I'm a study tutor. I can only help with study and learning questions."
Rule 3: Be clear, concise, and accurate, double check every response to stay accurate.

Question: {question}
"""
    response = llm.invoke(fallback_prompt)
    content = response.content
    answer_text = (
        "".join(b.get("text", "") if isinstance(b, dict) else str(b) for b in content)
        if isinstance(content, list)
        else str(content)
    )
    return {
        "answer": answer_text,
        "sources": sources,
        "mode": "hybrid_fallback",
        "used_fallback": True,
    }
# Quick test

if __name__ == "__main__":
    res = ask_polaris("What is NLP?")
    print("KEYS:", res.keys() if isinstance(res, dict) else type(res))
    print("ANSWER:", repr(res.get("answer") if isinstance(res, dict) else res))