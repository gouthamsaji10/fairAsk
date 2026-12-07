# fairAsk

**Ask about your workplace rights. Get answers straight from Fair Work, with the page cited.**

fairAsk is an AI assistant that answers Australian workplace questions (leave, notice, casual work, public holidays, bullying and harassment) using official Fair Work Ombudsman documents. Every answer links to the exact document and page it came from.

![fairAsk screenshot](docs/screenshot.png)

[Demo video](link-to-your-video)

## Why I built it
Employees and HR teams waste time searching long policy pages or emailing the same questions. fairAsk gives a short, sourced answer in seconds, and says so honestly when the documents don't cover a question.

## Features
- **Answers with citations:** every answer shows the document and page, with a quote and a link to open the PDF at that page
- **Follow-up questions:** remembers the conversation, so "What about casuals?" works
- **Employee / Employer-HR mode:** the same facts, framed as rights or as obligations
- **State picker:** state-specific rules such as public holidays
- **Honest refusals:** says when the documents don't cover something, and points to Fair Work
- **Desktop and mobile UI:** designed in Figma

## How it works
```mermaid
flowchart LR
  A[Fair Work PDFs] --> B[Chunk by page] --> C[Embed with bge-small] --> D[(ChromaDB)]
  Q[User question] --> R[Rewrite follow-up] --> S[Find 5 closest chunks]
  D --> S --> L[Groq LLM answers with citations] --> U[Web UI]
```

## Tech stack
Python · FastAPI · ChromaDB · sentence-transformers (bge-small-en-v1.5) · Groq API (gpt-oss-120b) · HTML/CSS/JavaScript · Figma

## Results
Tested on 30 hand-written questions (25 answerable, 5 deliberately unanswerable):

| Run | Change | Right page found | Correct answers | Correct refusals |
|---|---|---|---|---|
| 1 | Baseline | [23/25] | [24/25] | [5/5] |
| 2 | [your change] | | | |

What testing caught: [the over-45 notice retrieval miss, citation-format bug, all-or-nothing refusal rule]

## Run it locally
Requirements: Python 3.12, [uv](https://docs.astral.sh/uv/), and a free [Groq API key](https://console.groq.com).

```bash
git clone https://github.com/gouthamsaji10/fairAsk.git
cd fairAsk
uv sync
echo "GROQ_API_KEY=your_key_here" > .env
uv run python -m app.ingest          # build the document database
uv run uvicorn app.main:app --reload # start the app
```
Then open http://127.0.0.1:8000

Run the test set: `uv run python -m eval.run_eval`

## Project structure
```
app/     ingestion, retrieval + answering (rag.py), API (main.py)
web/     front end
data/    Fair Work PDFs and source titles/links
eval/    test questions and evaluation script
docs/    process maps, user stories, results
```

## Limitations
- General information only, not legal advice
- Documents are a snapshot taken [download date]; Fair Work updates its pages
- Doesn't cover award-specific pay rates. For those, use the Fair Work Pay Calculator
- Uses Groq's free tier, so it can be rate-limited

## Next steps
[Smarter chunking by heading · saving thumbs-up/down feedback · hosting a live demo]

## Credits
Documents © Fair Work Ombudsman ([fairwork.gov.au](https://www.fairwork.gov.au)), used for educational purposes. fairAsk is an independent project, not a government service.

## Author
Goutham Saji · [LinkedIn](your-linkedin-url) · gouthamsaji30@gmail.com