import { useLayoutEffect, useRef } from "react";
import { Checkbox, Choice, TextArea, TextField } from "../../design-system/components";
import type { Content, MediaInfo } from "../../lib/bindings";
import { nextGroup } from "../../lib/cloze";
import { useShortcut } from "../../lib/useShortcut";
import { OcclusionEditor } from "./OcclusionEditor";
import { Rows } from "./Rows";
import s from "./Editor.module.css";
import { t } from "../../i18n";

export interface ContentFormProps {
  content: Content;
  onChange: (content: Content) => void;
  /** Problems by field path, from the core. */
  errors: Record<string, string>;
  /** Store a picture file; null when it could not be stored. */
  upload: (file: File) => Promise<MediaInfo | null>;
}

const mdHint = () => t().editor.matterHint;

/** Fields of one exercise kind. */
export function ContentForm({ content, onChange, errors, upload }: ContentFormProps) {
  const e = (path: string) => errors[path];
  switch (content.kind) {
    case "flashcard":
      return (
        <>
          <TextArea
            label={t().editor.question}
            matter
            value={content.front}
            error={e("front")}
            hint={mdHint()}
            onChange={(ev) => onChange({ ...content, front: ev.target.value })}
          />
          <TextArea
            label={t().editor.answer}
            matter
            value={content.back}
            error={e("back")}
            onChange={(ev) => onChange({ ...content, back: ev.target.value })}
          />
          <Checkbox
            checked={content.reversible}
            onChange={(ev) => onChange({ ...content, reversible: ev.target.checked })}
          >
            {t().editor.reverse}
          </Checkbox>
        </>
      );
    case "cloze":
      return <ClozeField content={content} onChange={onChange} error={e("text")} />;
    case "multiple_choice":
      return (
        <>
          <Prompt content={content} onChange={onChange} error={e("prompt")} />
          <Group label={t().editor.options} help={t().editor.optionsHelp}>
            <Rows
              items={content.options}
              onChange={(options) => onChange({ ...content, options })}
              blank={() => ({ text: "", correct: false })}
              addLabel={t().editor.addOption}
              noun={t().editor.optionNoun}
              error={e("options")}
              render={(o, update, n) => (
                <div className={s.option}>
                  <Checkbox
                    checked={o.correct}
                    onChange={(ev) => update({ ...o, correct: ev.target.checked })}
                    aria-label={t().editor.optionCorrect(n)}
                  >
                    <span className={s.visuallyHidden}>{t().editor.correct}</span>
                  </Checkbox>
                  <TextField
                    label={t().editor.option(n)}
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
            label={t().editor.statement}
            matter
            value={content.statement}
            error={e("statement")}
            hint={mdHint()}
            onChange={(ev) => onChange({ ...content, statement: ev.target.value })}
          />
          <Choice
            label={t().editor.thisStatement}
            value={content.answer ? "true" : "false"}
            options={[
              { value: "true", label: t().common.true },
              { value: "false", label: t().common.false },
            ]}
            onChange={(v) => onChange({ ...content, answer: v === "true" })}
          />
        </>
      );
    case "type_in":
      return (
        <>
          <Prompt content={content} onChange={onChange} error={e("prompt")} />
          <Group label={t().editor.accepted} help={t().editor.acceptedHelp}>
            <Rows
              items={content.answers}
              onChange={(answers) => onChange({ ...content, answers })}
              blank={() => ""}
              addLabel={t().editor.addSpelling}
              noun={t().editor.answerNoun}
              error={e("answers")}
              render={(a, update, n) => (
                <TextField
                  label={n === 1 ? t().editor.answer : t().editor.otherSpelling(n - 1)}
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
          <Prompt
            content={content}
            onChange={onChange}
            error={e("prompt")}
            label={t().editor.task}
          />
          <Group label={t().editor.inOrder} help={t().editor.shuffled}>
            <Rows
              items={content.items}
              onChange={(items) => onChange({ ...content, items })}
              blank={() => ""}
              addLabel={t().editor.addItem}
              noun={t().editor.itemNoun}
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
          <Prompt
            content={content}
            onChange={onChange}
            error={e("prompt")}
            label={t().editor.task}
          />
          <Group label={t().editor.pairs} help={t().editor.pairsHelp}>
            <Rows
              items={content.pairs}
              onChange={(pairs) => onChange({ ...content, pairs })}
              blank={() => ({ left: "", right: "" })}
              addLabel={t().editor.addPair}
              noun={t().editor.pairNoun}
              error={e("pairs")}
              render={(p, update, n) => (
                <div className={s.pair}>
                  <TextField
                    label={t().editor.term(n)}
                    matter
                    value={p.left}
                    error={e(`pairs[${n - 1}].left`)}
                    onChange={(ev) => update({ ...p, left: ev.target.value })}
                  />
                  <TextField
                    label={t().editor.match}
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
          <Prompt
            content={content}
            onChange={onChange}
            error={e("prompt")}
            label={t().editor.task}
          />
          <Group label={t().editor.groups} help={t().editor.groupsHelp}>
            <Rows
              items={content.categories}
              onChange={(categories) => onChange({ ...content, categories })}
              blank={() => ({ name: "", items: [""] })}
              addLabel={t().editor.addGroup}
              noun={t().editor.groupNoun}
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
                      label={t().editor.group(n)}
                      value={c.name}
                      error={e(`categories[${i}].name`)}
                      onChange={(ev) => update({ ...c, name: ev.target.value })}
                    />
                    <TextArea
                      label={t().editor.groupItems}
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
            label={t().editor.model}
            matter
            rows={4}
            value={content.reference}
            error={e("reference")}
            hint={t().editor.modelHint}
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
  label,
}: {
  content: C;
  onChange: (c: C) => void;
  error: string | undefined;
  label?: string;
}) {
  return (
    <TextArea
      label={label ?? t().editor.question}
      matter
      value={content.prompt}
      error={error}
      hint={mdHint()}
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
        label={t().editor.cloze}
        matter
        rows={4}
        value={content.text}
        error={error}
        hint={t().editor.clozeHint}
        onChange={(ev) => onChange({ ...content, text: ev.target.value })}
      />
      <button
        type="button"
        className={s.addRow}
        onMouseDown={(ev) => ev.preventDefault()}
        onClick={makeGap}
      >
        {t().editor.makeGap}
      </button>
    </div>
  );
}
