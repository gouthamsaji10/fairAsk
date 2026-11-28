import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent.parent
DOCS_DIR = BASE_DIR / 'data' / 'docs'
CHROMA_DIR = BASE_DIR / 'data' / 'chroma'
WEB_DIR = BASE_DIR / 'web'

GROQ_API_KEY = os.getenv('GROQ_API_KEY', '')
LLM_MODEL = os.getenv('LLM_MODEL', 'openai/gpt-oss-120b')
EMBED_MODEL = 'BAAI/bge-small-en-v1.5'

COLLECTION = 'fairwork'
CHUNK_SIZE = 800      # characters per chunk
CHUNK_OVERLAP = 150   # characters shared between neighbouring chunks
TOP_K = 5             # chunks sent to the model per question

REWRITE_MODEL = os.getenv('REWRITE_MODEL', 'openai/gpt-oss-20b')