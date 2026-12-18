import { useLayoutEffect, useRef } from "react";
import { Checkbox, Choice, TextArea, TextField } from "../../design-system/components";
import type { Content, MediaInfo } from "../../lib/bindings";
import { nextGroup } from "../../lib/cloze";
import { useShortcut } from "../../lib/useShortcut";
import { OcclusionEditor } from "./OcclusionEditor";
import { Rows } from "./Rows";
import s from "./Editor.module.css";

export interface ContentFormProps {
  content: Content;
  onChange: (content: Content) => void;
  /** Problems by field path, from the core. */
  errors: Record<string, string>;
  /** Store a picture file; null when it could not be stored. */
  upload: (file: File) => Promise<MediaInfo | null>;
}

const MD_HINT =
  "Можно Markdown, формулы $a^2 + b^2 = c^2$ и картинки: вставьте или перетащите файл";

/** Fields of one exercise kind. */
export function ContentForm({ content, onChange, errors, upload }: ContentFormProps) {
  const e = (path: string) => errors[path];
  switch (content.kind) {
    case "flashcard":
      return (
        <>
          <TextArea
            label="Вопрос"
            matter
            value={content.front}
            error={e("front")}
            hint={MD_HINT}
            onChange={(ev) => onChange({ ...content, front: ev.target.value })}
          />
          <TextArea
            label="Ответ"
            matter
            value={content.back}
            error={e("back")}
            onChange={(ev) => onChange({ ...content, back: ev.target.value })}
          />
          <Checkbox
            checked={content.reversible}
            onChange={(ev) => onChange({ ...content, reversible: ev.target.checked })}
          >
            Спрашивать и наоборот: по ответу вспомнить вопрос
          </Checkbox>
        </>
      );
    case "cloze":
      return <ClozeField content={content} onChange={onChange} error={e("text")} />;
    case "multiple_choice":
      return (
        <>
          <Prompt content={content} onChange={onChange} error={e("prompt")} />
          <Group label="Варианты" help="Отметьте все верные. При показе варианты перемешаются.">
            <Rows
              items={content.options}
              onChange={(options) => onChange({ ...content, options })}
              blank={() => ({ text: "", correct: false })}
              addLabel="Добавить вариант"
              noun="вариант"
              error={e("options")}
              render={(o, update, n) => (
                <div className={s.option}>
                  <Checkbox
                    checked={o.correct}
                    onChange={(ev) => update({ ...o, correct: ev.target.checked })}
                    aria-label={`Вариант ${n} верный`}
                  >
                    <span className={s.visuallyHidden}>Верный</span>
                  </Checkbox>
                  <TextField
                    label={`Вариант ${n}`}
                    matter
                    value={o.text}
                    error={e(`options[${n - 1}].text`)}
                    onChange={(ev) => update({ ...o, text: ev.target.value })}
                  />
                </div>
              )}
            />
          </Group>
        </>
      );
    case "true_false":
      return (
        <>
          <TextArea
            label="Утверждение"
            matter
            value={content.statement}
            error={e("statement")}
            hint={MD_HINT}
            onChange={(ev) => onChange({ ...content, statement: ev.target.value })}
          />
          <Choice
            label="Это утверждение"
            value={content.answer ? "true" : "false"}
            options={[
              { value: "true", label: "Верно" },
              { value: "false", label: "Неверно" },
            ]}
            onChange={(v) => onChange({ ...content, answer: v === "true" })}
          />
        </>
      );
    case "type_in":
      return (
        <>
          <Prompt content={content} onChange={onChange} error={e("prompt")} />
          <Group
            label="Принимаемые ответы"
            help="Первый показывается как эталон. Регистр, ё и знаки препинания не важны, мелкие опечатки прощаются."
          >
            <Rows
              items={content.answers}
              onChange={(answers) => onChange({ ...content, answers })}
              blank={() => ""}
              addLabel="Добавить другое написание"
              noun="ответ"
              error={e("answers")}
              render={(a, update, n) => (
                <TextField
                  label={n === 1 ? "Ответ" : `Ещё вариант ${n - 1}`}
                  matter
                  value={a}
                  error={e(`answers[${n - 1}]`)}
                  onChange={(ev) => update(ev.target.value)}
                />
              )}
            />
          </Group>
        </>
      );
    case "ordering":
      return (
        <>
          <Prompt content={content} onChange={onChange} error={e("prompt")} label="Задание" />
          <Group label="Элементы в правильном порядке" help="При показе они перемешаются.">
            <Rows
              items={content.items}
              onChange={(items) => onChange({ ...content, items })}
              blank={() => ""}
              addLabel="Добавить элемент"
              noun="элемент"
              reorder
              error={e("items")}
              render={(x, update, n) => (
                <TextField
                  label={`${n}.`}
                  matter
                  value={x}
                  error={e(`items[${n - 1}]`)}
                  onChange={(ev) => update(ev.target.value)}
                />
              )}
            />
          </Group>
        </>
      );
    case "matching":
      return (
        <>
          <Prompt content={content} onChange={onChange} error={e("prompt")} label="Задание" />
          <Group label="Пары" help="Правая колонка перемешается при показе.">
            <Rows
              items={content.pairs}
              onChange={(pairs) => onChange({ ...content, pairs })}
              blank={() => ({ left: "", right: "" })}
              addLabel="Добавить пару"
              noun="пару"
              error={e("pairs")}
              render={(p, update, n) => (
                <div className={s.pair}>
                  <TextField
                    label={`Понятие ${n}`}
                    matter
                    value={p.left}
                    error={e(`pairs[${n - 1}].left`)}
                    onChange={(ev) => update({ ...p, left: ev.target.value })}
                  />
                  <TextField
                    label="Соответствие"
                    matter
                    value={p.right}
                    error={e(`pairs[${n - 1}].right`)}
                    onChange={(ev) => update({ ...p, right: ev.target.value })}
                  />
                </div>
              )}
            />
          </Group>
        </>
      );
    case "categorize":
      return (
        <>
          <Prompt content={content} onChange={onChange} error={e("prompt")} label="Задание" />
          <Group
            label="Группы"
            help="Элементы всех групп перемешаются, их нужно будет разложить обратно."
          >
            <Rows
              items={content.categories}
              onChange={(categories) => onChange({ ...content, categories })}
              blank={() => ({ name: "", items: [""] })}
              addLabel="Добавить группу"
              noun="группу"
              error={e("categories")}
              render={(c, update, n) => {
                const i = n - 1;
                const itemErrors = Object.entries(errors)
                  .filter(
                    ([path]) =>
                      path === `categories[${i}].items` ||
                      path.startsWith(`categories[${i}].items[`),
                  )
                  .map(([, m]) => m);
                return (
                  <div className={s.category}>
                    <TextField
                      label={`Группа ${n}`}
                      value={c.name}
                      error={e(`categories[${i}].name`)}
                      onChange={(ev) => update({ ...c, name: ev.target.value })}
                    />
                    <TextArea
                      label="Элементы, по одному в строке"
                      matter
                      value={c.items.join("\n")}
                      error={itemErrors.length ? itemErrors.join("; ") : undefined}
                      onChange={(ev) => update({ ...c, items: ev.target.value.split("\n") })}
                    />
                  </div>
                );
              }}
            />
          </Group>
        </>
      );
    case "free_recall":
      return (
        <>
          <Prompt content={content} onChange={onChange} error={e("prompt")} />
          <TextArea
            label="Образец ответа"
            matter
            rows={4}
            value={content.reference}
            error={e("reference")}
            hint="С ним ответ сравнят после попытки своими словами."
            onChange={(ev) => onChange({ ...content, reference: ev.target.value })}
          />
        </>
      );
    case "image_occlusion":
      return (
        <OcclusionEditor content={content} onChange={onChange} errors={errors} upload={upload} />
      );
  }
}

type WithPrompt = Extract<Content, { prompt: string }>;

function Prompt<C extends WithPrompt>({
  content,
  onChange,
  error,
  label = "Вопрос",
}: {
  content: C;
  onChange: (c: C) => void;
  error: string | undefined;
  label?: string;
}) {
  return (
    <TextArea
      label={label}
      matter
      value={content.prompt}
      error={error}
      hint={MD_HINT}
      onChange={(ev) => onChange({ ...content, prompt: ev.target.value })}
    />
  );
}

function Group({
  label,
  help,
  children,
}: {
  label: string;
  help: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset className={s.group}>
      <legend className={s.groupLabel}>{label}</legend>
      <p className={s.help}>{help}</p>
      {children}
    </fieldset>
  );
}

type Cloze = Extract<Content, { kind: "cloze" }>;

/** Cloze text with a helper that turns the selection into a gap. */
function ClozeField({
  content,
  onChange,
  error,
}: {
  content: Cloze;
  onChange: (c: Content) => void;
  error: string | undefined;
}) {
  const area = useRef<HTMLDivElement>(null);
  // Where to put the caret once the new text is rendered.
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = area.current?.querySelector("textarea");
    if (!el || caret.current === null) return;
    el.focus();
    el.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [content.text]);
  const makeGap = () => {
    const el = area.current?.querySelector("textarea");
    if (!el) return;
    const { selectionStart: a, selectionEnd: b, value } = el;
    const word = value.slice(a, b).trim() || "…";
    const gap = `{{c${nextGroup(value)}::${word}}}`;
    caret.current = a + gap.length;
    onChange({ ...content, text: value.slice(0, a) + gap + value.slice(b) });
  };
  useShortcut("k", makeGap, { mod: true });
  return (
    <div ref={area} className={s.cloze}>
      <TextArea
        label="Текст с пропусками"
        matter
        rows={4}
        value={content.text}
        error={error}
        hint="Пропуск пишется как {{слово}} или {{c1::слово::подсказка}}. Выделите слово и нажмите ⌘K или Ctrl+K."
        onChange={(ev) => onChange({ ...content, text: ev.target.value })}
      />
      <button
        type="button"
        className={s.addRow}
        onMouseDown={(ev) => ev.preventDefault()}
        onClick={makeGap}
      >
        Сделать выделенное пропуском
      </button>
    </div>
  );
}
