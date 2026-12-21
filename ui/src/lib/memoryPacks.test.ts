import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import { previewOf, readCsvText, readPackText } from "./memoryPacks";

const error = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return e instanceof ApiError ? `${e.kind}: ${e.message}` : String(e);
  }
  return "no error";
};

describe("readPackText", () => {
  it("finds the pack in text around it and checks each exercise", () => {
    const pack = readPackText(
      `Конечно! {"title": " ", "decks": [{"name": "A", "exercises": [
        {"kind": "type_in", "prompt": "?", "answers": []},
        {"kind": "cloze", "text": " "},
        {"kind": "flashcard", "front": "a", "back": "b", "tags": ["x", 1]},
        "nope"
      ], "decks": [{"name": ""}, {"name": "B", "exercises": 5}]}]} Готово`,
    );
    expect(pack.title).toBe("Без названия");
    expect(pack.decks[0]?.exercises).toEqual([
      { exercise: { kind: "flashcard", front: "a", back: "b" }, tags: ["x"] },
    ]);
    expect(pack.decks[0]?.decks.map((d) => d.name)).toEqual(["B"]);
    expect(pack.issues.map((i) => `${i.at} | ${i.path} | ${i.message}`)).toEqual([
      "A, упражнение 1 | answers | список пуст",
      "A, упражнение 2 | text | не должно быть пустым",
      "A, упражнение 4 |  | упражнение должно быть объектом",
      "A, тема 1 | name | у темы нет названия",
    ]);
    expect(previewOf(pack)).toMatchObject({ exercises: 1, rejected: 3, pictures: 0 });
  });

  it("keeps code fences inside exercises", () => {
    const code = "Что выведет код?\n```python\nprint({1: 2})\n```\nПодумайте.";
    const pack = {
      title: "T",
      decks: [{ name: "A", exercises: [{ kind: "flashcard", front: code, back: "b" }] }],
    };
    for (const body of [JSON.stringify(pack), JSON.stringify(pack, null, 2)]) {
      for (const text of [
        body,
        `\`\`\`json\n${body}\n\`\`\``,
        `\`\`\`json\r\n${body}\r\n\`\`\`\r\n`,
        `\`\`\`json\n${body}\`\`\``,
        `${body}\n\`\`\``,
        `Конечно! ${body} Готово.`,
        `Вот пакет:\n\`\`\`json\n${body}\n\`\`\`\nУдачи!`,
        `Вот {пакет}:\n  \`\`\`json\n${body}\n  \`\`\`\nЗапуск:\n\`\`\`sh\nf() { ls; }\n\`\`\``,
      ]) {
        expect(readPackText(text).decks[0]?.exercises[0]?.exercise, text).toMatchObject({
          front: code,
        });
      }
    }
  });

  it("refuses what is not a pack", () => {
    expect(error(() => readPackText("nope"))).toMatch(/^bad_pack: это не JSON/);
    expect(error(() => readPackText("[1]"))).toMatch(
      /^bad_pack: это не JSON|пакет должен быть объектом/,
    );
    expect(error(() => readPackText('{"version": 2, "decks": [{}]}'))).toMatch(
      /более новой версией/,
    );
    expect(error(() => readPackText('{"decks": []}'))).toMatch(/нет тем/);
  });
});

describe("readCsvText", () => {
  it("takes the delimiter from the first line and skips a header", () => {
    const tab = readCsvText("﻿term\tdefinition\na\tb\t#t1, t2\n\nc\t", "T");
    expect(tab.decks[0]?.exercises).toEqual([
      {
        exercise: { kind: "flashcard", front: "a", back: "b", reversible: false },
        tags: ["t1", "t2"],
      },
    ]);
    expect(tab.issues).toEqual([
      { at: "T, строка 4", path: "2 столбец", message: "не должно быть пустым" },
    ]);
    expect(readCsvText("a,b", "T").decks[0]?.exercises).toHaveLength(1);
    expect(error(() => readCsvText("вопрос;ответ", "T"))).toMatch(/в таблице нет строк/);
  });
});
