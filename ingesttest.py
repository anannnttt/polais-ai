import os
import fitz
from pptx import Presentation
from dotenv import load_dotenv
from langchain_google_genai import ChatGoogleGenerativeAI   
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_chroma import Chroma

load_dotenv()

# Bas yahan file ka naam badal dena (.pdf ya .pptx)
FILE_PATH = "NLTK.pdf"  

text_splitter = RecursiveCharacterTextSplitter(
    chunk_size=500,
    chunk_overlap=50
)

all_chunks = []
ext = os.path.splitext(FILE_PATH)[1].lower()

if ext == ".pdf":
    doc = fitz.open(FILE_PATH)
    for page in doc:
        text = page.get_text()
        if text.strip():
            chunks = text_splitter.create_documents([text])
            all_chunks.extend(chunks)
    doc.close()

elif ext == ".pptx":
    prs = Presentation(FILE_PATH)
    for slide in prs.slides:
        parts = []
        for shape in slide.shapes:
            if shape.has_text_frame and shape.text_frame.text.strip():
                parts.append(shape.text_frame.text.strip())
            if shape.has_table:
                for row in shape.table.rows:
                    row_txt = " | ".join(cell.text.strip() for cell in row.cells if cell.text.strip())
                    if row_txt:
                        parts.append(row_txt)
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                parts.append(f"Notes: {notes}")
        
        slide_text = "\n".join(parts)
        if slide_text.strip():
            chunks = text_splitter.create_documents([slide_text])
            all_chunks.extend(chunks)
else:
    raise ValueError("Sirf .pdf ya .pptx file support hai!")

print(f"Total chunks across file: {len(all_chunks)}")

embeddings = HuggingFaceEmbeddings(model="all-MiniLM-L6-v2")

vector_store = Chroma.from_documents(
    documents=all_chunks,
    embedding=embeddings,
    persist_directory="./chroma_db"
)

retriever = vector_store.as_retriever(search_kwargs={"k": 3})
print("\nSuccessfully stored documents!")

llm = ChatGoogleGenerativeAI(
    model="gemini-3.5-flash",
    temperature=0.3
)

query = "what is NLP and can i do NLP in c language?"
retrieved_docs = retriever.invoke(query)
context_text = "\n\n".join([d.page_content for d in retrieved_docs])

prompt = f"""
Use the following context to answer the question.

Context:
{context_text}

Question: {query}
"""

response = llm.invoke(prompt)
print("\n--- AI Answer ---")
print(response.content)