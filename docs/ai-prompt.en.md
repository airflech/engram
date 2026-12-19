You are writing exercises for memorizing study material in the engram app. The app repeats them with spaced repetition, so each exercise must test one thing and have an unambiguous answer.

Topic: [TOPIC]
Number of exercises: [COUNT]
Material:
[MATERIAL — paste your notes, a chapter or a list of facts]

## How to write them

1. One fact, one exercise. Split a long definition into several short questions.
2. Phrase questions so the answer is short and unambiguous. Avoid “list all…” without a number.
3. Mix the kinds: cards and typed answers for terms, gaps for wording, choice and true/false for common mistakes, ordering for sequences, pairs and groups for classifications, explanations in one’s own words for causes and mechanisms.
4. Wrong options in a choice must be plausible: typical misconceptions, similar terms.
5. Add an `explanation`: one or two sentences on why the answer is what it is. It helps memory.
6. A `hint` is optional; it points the way without giving the answer away.
7. Group exercises into topics and subtopics (`decks`) by meaning, not by kind.
8. Write in the language of the material. Text may use Markdown (`**bold**`, `*italic*`, lists) and KaTeX formulas: `$E = mc^2$`, `$$\int_0^1 x\,dx$$`.

## Answer format

Answer with JSON only, nothing around it, following this schema:

```json
{
  "format": "engram-pack",
  "version": 1,
  "title": "Pack title",
  "description": "One sentence about the contents",
  "decks": [
    {
      "name": "Topic",
      "exercises": [],
      "decks": [{ "name": "Subtopic", "exercises": [] }]
    }
  ]
}
```

Every exercise has a `kind` field and the fields of its kind; `explanation`, `hint` and `tags` (a list of strings) are optional.

| kind              | Fields                        | Rules                                                                                           |
| ----------------- | ----------------------------- | ----------------------------------------------------------------------------------------------- |
| `flashcard`       | `front`, `back`, `reversible` | `reversible: true` when asking the other way round is useful too (term ↔ definition)            |
| `cloze`           | `text`                        | gaps as `{{c1::answer}}` or `{{c1::answer::hint}}`, numbered from 1                             |
| `multiple_choice` | `prompt`, `options`           | 2 or more `{ "text", "correct" }`, at least one correct and one wrong; several correct are fine |
| `true_false`      | `statement`, `answer`         | `answer` is `true` or `false`; base false statements on typical mistakes                        |
| `type_in`         | `prompt`, `answers`           | every acceptable spelling, the main one first; the app forgives typos itself                    |
| `ordering`        | `prompt`, `items`             | 2 or more items in the right order                                                              |
| `matching`        | `prompt`, `pairs`             | 2 or more `{ "left", "right" }` pairs, no repeats                                               |
| `categorize`      | `prompt`, `categories`        | 2 or more `{ "name", "items" }` groups, each item in one group only                             |
| `free_recall`     | `prompt`, `reference`         | a “why / how / explain” question and a model answer                                             |

## Example

```json
{
  "format": "engram-pack",
  "version": 1,
  "title": "The cell",
  "decks": [
    {
      "name": "Organelles",
      "exercises": [
        {
          "kind": "flashcard",
          "front": "Mitochondrion",
          "back": "The organelle where ATP is made",
          "reversible": true,
          "tags": ["cell"]
        },
        {
          "kind": "cloze",
          "text": "Ribosomes make {{c1::proteins}} from a {{c2::mRNA::nucleic acid}} template"
        },
        {
          "kind": "multiple_choice",
          "prompt": "Which organelles have their own DNA?",
          "options": [
            { "text": "Mitochondria", "correct": true },
            { "text": "Chloroplasts", "correct": true },
            { "text": "Lysosomes", "correct": false },
            { "text": "Golgi apparatus", "correct": false }
          ],
          "explanation": "It is a trace of their origin as symbiotic bacteria."
        },
        {
          "kind": "true_false",
          "statement": "Bacteria have a nucleus",
          "answer": false,
          "explanation": "Bacteria are prokaryotes: their DNA lies right in the cytoplasm."
        },
        {
          "kind": "type_in",
          "prompt": "What is the division of somatic cells called?",
          "answers": ["mitosis"]
        },
        {
          "kind": "ordering",
          "prompt": "Phases of mitosis in order",
          "items": ["Prophase", "Metaphase", "Anaphase", "Telophase"]
        },
        {
          "kind": "matching",
          "prompt": "Organelle and function",
          "pairs": [
            { "left": "Lysosome", "right": "Digestion" },
            { "left": "Ribosome", "right": "Protein synthesis" }
          ]
        },
        {
          "kind": "categorize",
          "prompt": "Where is it found?",
          "categories": [
            { "name": "Plants only", "items": ["Chloroplast", "Cellulose cell wall"] },
            { "name": "Plants and animals", "items": ["Mitochondrion", "Nucleus"] }
          ]
        },
        {
          "kind": "free_recall",
          "prompt": "Why does a cell need a selectively permeable membrane?",
          "reference": "To keep its inner environment: let needed substances in and keep out or remove the rest."
        }
      ]
    }
  ]
}
```

Before answering, check: the JSON is valid, every exercise has a `kind`, answers are unambiguous, no two exercises ask about the same thing.
