import chromadb
from pypdf import PdfReader
from sentence_transformers import SentenceTransformer

from app import config


def chunk_text(text, size, overlap):
    text = ' '.join(text.split())  # collapse line breaks and extra spaces
    chunks, start = [], 0
    while start < len(text):
        end = start + size
        chunks.append(text[start:end])
        if end >= len(text):
            break
        start = end - overlap
    return chunks


def load_chunks():
    records = []
    for pdf_path in sorted(config.DOCS_DIR.glob('*.pdf')):
        reader = PdfReader(pdf_path)
        for page_num, page in enumerate(reader.pages, start=1):
            text = page.extract_text() or ''
            for i, chunk in enumerate(chunk_text(text, config.CHUNK_SIZE, config.CHUNK_OVERLAP)):
                if len(chunk) < 50:  # skip near-empty bits like page numbers
                    continue
                records.append({
                    'id': f'{pdf_path.stem}-p{page_num}-c{i}',
                    'text': chunk,
                    'metadata': {'source': pdf_path.name, 'page': page_num},
                })
    return records


def main():
    records = load_chunks()
    print(f'Loaded {len(records)} chunks from {config.DOCS_DIR}')

    model = SentenceTransformer(config.EMBED_MODEL)
    vectors = model.encode(
        [r['text'] for r in records],
        normalize_embeddings=True,
        show_progress_bar=True,
    )

    client = chromadb.PersistentClient(path=str(config.CHROMA_DIR))
    try:
        client.delete_collection(config.COLLECTION)  # start fresh each run
    except Exception:
        pass
    collection = client.create_collection(config.COLLECTION)
    collection.add(
        ids=[r['id'] for r in records],
        documents=[r['text'] for r in records],
        metadatas=[r['metadata'] for r in records],
        embeddings=vectors.tolist(),
    )
    print(f'Stored {collection.count()} chunks in ChromaDB')


if __name__ == '__main__':
    main()