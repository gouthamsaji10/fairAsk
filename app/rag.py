import chromadb
import re
import json
from urllib.parse import quote
from groq import Groq
from sentence_transformers import SentenceTransformer

from app import config

REFUSAL = "I couldn't find this in the policy documents."

SYSTEM_PROMPT = f'''You are a workplace policy assistant for employees in Australia.
Answer ONLY from the numbered sources you are given.
Rules:
- Cite every fact with its source number in square brackets, like [1] or [2][3].
- If the sources do not answer the question, answer in 2 to 5 plain sentences.
- If the sources only partly answer it, say what they DO say (with citations), then say clearlywhat they don't cover, and point to the next step the sources mention (a Fair Work page or tool).
- Only if the sources say nothing relevant at all, reply exactly: {REFUSAL}
- Never invent numbers, dates, rates or rules. Only mention links or tools that appear in the sources.'''

# Loaded once when the server starts, not on every question
_embedder = SentenceTransformer(config.EMBED_MODEL)
_collection = chromadb.PersistentClient(path=str(config.CHROMA_DIR)).get_collection(config.COLLECTION)
_llm = Groq(api_key=config.GROQ_API_KEY)

SOURCES_META = json.loads((config.BASE_DIR / 'data' / 'sources.json').read_text())
STATES = {'VIC': 'Victoria', 'NSW': 'New South Wales', 'QLD': 'Queensland', 'SA': 'South Australia',
          'WA': 'Western Australia', 'TAS': 'Tasmania', 'ACT': 'Australian Capital Territory', 'NT': 'Northern Territory'}
TONE = {
    'employee': "The user is an employee. Explain their rights directly ('you get...').",
    'employer': "The user is an employer or HR. Explain the employer's obligations ('you must give your employees...').",
}


def retrieve(question, k=config.TOP_K):
    query_vector = _embedder.encode([question], normalize_embeddings=True).tolist()
    res = _collection.query(query_embeddings=query_vector, n_results=k)
    hits = []
    for text, meta, dist in zip(res['documents'][0], res['metadatas'][0], res['distances'][0]):
        hits.append({'text': text, 'source': meta['source'], 'page': meta['page'], 'distance': round(dist, 3)})
    return hits


def build_context(hits):
    return '\n\n'.join(
        f"[{i}] ({h['source']}, page {h['page']})\n{h['text']}"
        for i, h in enumerate(hits, start=1)
    )

def clean_answer(text):
    text = re.sub(r'【(\d+)[^】]*】', r'[\1]', text)   # 【1†L1-L3】 -> [1]
    text = text.replace('**', '')                      # remove markdown bold
    text = text.replace('\u202f', ' ').replace('\u2011', '-')  # special spaces and hyphens
    return text.strip()

def answer(question, history=None, audience='employee', state='VIC'):
    history = history or []
    state_name = STATES.get(state, 'Victoria')
    search_q = condense(question, history)
    if 'holiday' in search_q.lower():
        search_q += f' in {state_name}'
    hits = retrieve(search_q)

    system = (SYSTEM_PROMPT + f"\n- {TONE.get(audience, TONE['employee'])}"
              f"\n- The user works in {state_name}. If a rule or date differs by state, only give the {state_name} one.")
    messages = [{'role': 'system', 'content': system}]
    messages += [{'role': t['role'], 'content': t['content']} for t in history[-6:]]
    messages.append({'role': 'user', 'content': f'Sources:\n{build_context(hits)}\n\nQuestion: {question}'})

    response = _llm.chat.completions.create(
        model=config.LLM_MODEL, messages=messages,
        temperature=0.2, max_completion_tokens=1024, reasoning_effort='low',
    )
    text = clean_answer(response.choices[0].message.content or REFUSAL)
    cited = sorted({int(n) for n in re.findall(r'\[(\d+)\]', text)})
    text = re.sub(r'\s*\[\d+\]', '', text).strip()

    sources = []
    for new_id, old_id in enumerate([c for c in cited if 1 <= c <= len(hits)], start=1):  # renumber 1, 2, 3...
        h = hits[old_id - 1]
        meta = SOURCES_META.get(h['source'], {})
        sources.append({
            'id': new_id,
            'title': meta.get('title', h['source']),
            'page': h['page'],
            'quote': h['text'][:300] + ('…' if len(h['text']) > 300 else ''),
            'pdf_url': f"/files/{quote(h['source'])}#page={h['page']}",
            'web_url': meta.get('url'),
            'updated': meta.get('updated'),
        })
    retrieved = [{'id': i, 'source': h['source'], 'page': h['page']} for i, h in enumerate(hits, start=1)]
    return {'answer': text, 'sources': sources, 'retrieved': retrieved, 'search_query': search_q}

def condense(question, history):
    """Turn a follow-up like 'What about casuals?' into a standalone search question."""
    if not history:
        return question
    convo = '\n'.join(f"{t['role']}: {t['content']}" for t in history[-6:])
    r = _llm.chat.completions.create(
        model=config.REWRITE_MODEL,
        messages=[
            {'role': 'system', 'content': 'Rewrite the final user question as one standalone question, using the conversation for context. Reply with the question only.'},
            {'role': 'user', 'content': f'{convo}\nuser: {question}'},
        ],
        temperature=0, max_completion_tokens=200, reasoning_effort='low',
    )
    return (r.choices[0].message.content or question).strip()


if __name__ == '__main__':
    import sys
    question = ' '.join(sys.argv[1:]) or 'How many weeks of annual leave does a full-time employee get?'
    result = answer(question)
    print(result['answer'], '\n')
    for s in result['sources']:
        print(f"[{s['id']}] {s['title']}, page {s['page']}")