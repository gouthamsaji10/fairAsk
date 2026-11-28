import csv
import time
import unicodedata

from app import config, rag

EVAL_DIR = config.BASE_DIR / 'eval'
REFUSAL_KEY = "couldn't find this in the policy documents"
PAUSE_SECONDS = 20  # keeps you under Groq's free tokens-per-minute limit

def normalise(s):
    s = unicodedata.normalize('NFKC', s)  # special spaces -> normal spaces
    return s.lower().replace('\u2019', "'").replace('\u2011', '-')


def pct(part, whole):
    return f'{part}/{whole} ({100 * part / whole:.0f}%)' if whole else 'n/a'


def main():
    with open(EVAL_DIR / 'questions.csv', newline='', encoding='utf-8') as f:
        rows = list(csv.DictReader(f))

    results = []
    for row in rows:
        out = rag.answer(row['question'])
        text = normalise(out['answer'])
        if row['type'] == 'unanswerable':
            retrieved = ''
            passed = REFUSAL_KEY in text
        else:
            retrieved = any(
                s['source'] == row['expected_source'] and str(s['page']) == row['expected_page']
                for s in out['retrieved']
            )
            keywords = [normalise(k.strip()) for k in row['expected_keywords'].split(';') if k.strip()]
            passed = all(k in text for k in keywords)
        results.append({
            'id': row['id'],
            'type': row['type'],
            'question': row['question'],
            'answer': out['answer'],
            'right_page_retrieved': retrieved,
            'auto_pass': passed,
            'has_citation': len(out['sources']) > 0,
            'manual_correct': '',  # you fill this in: Y or N
        })
        print(f"{row['id']:>3} {'PASS' if passed else 'FAIL'}  {row['question']}")
        if not passed:
            print('      ->', out['answer'][:250])
        time.sleep(PAUSE_SECONDS)

    with open(EVAL_DIR / 'results.csv', 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=results[0].keys())
        writer.writeheader()
        writer.writerows(results)

    answerable = [r for r in results if r['type'] == 'answerable']
    unanswerable = [r for r in results if r['type'] == 'unanswerable']
    print('\nRight page retrieved :', pct(sum(r['right_page_retrieved'] for r in answerable), len(answerable)))
    print('Keyword match        :', pct(sum(r['auto_pass'] for r in answerable), len(answerable)))
    print('Correct refusals     :', pct(sum(r['auto_pass'] for r in unanswerable), len(unanswerable)))
    print('Answers with citation:', pct(sum(r['has_citation'] for r in answerable), len(answerable)))


if __name__ == '__main__':
    main()