import groq
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from typing import Literal

from app import config, rag

app = FastAPI(title='Policy Q&A Assistant')


class Turn(BaseModel):
    role: Literal['user', 'assistant']
    content: str


class AskRequest(BaseModel):
    question: str = Field(min_length=3, max_length=500)
    audience: Literal['employee', 'employer'] = 'employee'
    state: Literal['VIC', 'NSW', 'QLD', 'SA', 'WA', 'TAS', 'ACT', 'NT'] = 'VIC'
    history: list[Turn] = Field(default_factory=list, max_length=6)


class Source(BaseModel):
    id: int
    title: str
    page: int
    quote: str
    pdf_url: str
    web_url: str | None = None
    updated: str | None = None


class AskResponse(BaseModel):
    answer: str
    sources: list[Source]


@app.get('/api/health')
def health():
    return {'status': 'ok', 'model': config.LLM_MODEL}


@app.post('/api/ask', response_model=AskResponse)
def ask(req: AskRequest):
    try:
        return rag.answer(req.question, [t.model_dump() for t in req.history], req.audience, req.state)
    except groq.RateLimitError:
        raise HTTPException(status_code=429, detail='Free limit reached. Wait a minute and try again.')
    except groq.APIError as e:
        raise HTTPException(status_code=502, detail=f'AI model error: {e}')


# Must come last: anything that is not /api/... is served from the web/ folder
app.mount('/files', StaticFiles(directory=config.DOCS_DIR), name='files')
app.mount('/', StaticFiles(directory=config.WEB_DIR, html=True), name='web')