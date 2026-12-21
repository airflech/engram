import { Matter, Occlusion } from "../../design-system/components";
import type { Content } from "../../lib/bindings";
import { blanked, parseCloze } from "../../lib/cloze";
import { useMediaUrl } from "../../lib/mediaUrl";
import s from "./Editor.module.css";
import { t } from "../../i18n";

/** How the learner will see the exercise, and the answer revealed after. */
export function Preview({
  content,
  hint,
  explanation,
}: {
  content: Content;
  hint: string;
  explanation: string;
}) {
  return (
    <aside className={s.preview} aria-label={t().editor.preview}>
      <p className={s.previewLabel}>{t().editor.asSeen}</p>
      <div className={s.card}>
        <Question content={content} />
        {hint.trim() && (
          <p className={s.previewHint}>
            {t().session.hintIs}
            <Matter inline text={hint} />
          </p>
        )}
      </div>
      <p className={s.previewLabel}>{t().editor.afterAnswer}</p>
      <div className={s.card}>
        <Answer content={content} />
        {explanation.trim() && <Matter className={s.explanation} text={explanation} />}
      </div>
    </aside>
  );
}

const Empty = () => <p className={s.placeholder}>{t().editor.previewEmpty}</p>;
const or = (text: string) =>
  text.trim() ? <Matter className={s.question} text={text} /> : <Empty />;

export function Question({ content }: { content: Content }) {
  switch (content.kind) {
    case "flashcard":
      return or(content.front);
    case "cloze":
      return or(blanked(content.text));
    case "true_false":
      return (
        <>
          {or(content.statement)}
          <p className={s.previewMeta}>{t().session.task.trueFalse}</p>
        </>
      );
    case "multiple_choice":
      return (
        <>
          {or(content.prompt)}
          <ul className={s.previewList}>
            {content.options
              .filter((o) => o.text.trim())
              .map((o, i) => (
                <li key={i}>
                  <Matter inline text={o.text} />
                </li>
              ))}
          </ul>
        </>
      );
    case "matching":
      return (
        <>
          {or(content.prompt)}
          <ul className={s.previewList}>
            {content.pairs
              .filter((p) => p.left.trim())
              .map((p, i) => (
                <li key={i}>
                  <Matter inline text={p.left} /> → ?
                </li>
              ))}
          </ul>
        </>
      );
    case "categorize":
      return (
        <>
          {or(content.prompt)}
          <p className={s.previewMeta}>
            {t().editor.groupsPreview}{" "}
            {content.categories
              .map((c) => c.name.trim())
              .filter(Boolean)
              .join(", ") || "—"}
          </p>
        </>
      );
    case "image_occlusion":
      return <Picture content={content} reveal={false} />;
    default:
      return or(content.prompt);
  }
}

export function Answer({ content }: { content: Content }) {
  switch (content.kind) {
    case "flashcard":
      return or(content.back);
    case "cloze": {
      const gaps = parseCloze(content.text).flatMap((g) => (g.type === "gap" ? [g.answer] : []));
      return gaps.length ? <List items={gaps} ordered /> : <Empty />;
    }
    case "true_false":
      return <p className={s.question}>{content.answer ? t().common.true : t().common.false}</p>;
    case "multiple_choice":
      return (
        <List
          items={content.options.filter((o) => o.correct && o.text.trim()).map((o) => o.text)}
        />
      );
    case "type_in":
      return <List items={content.answers.filter((a) => a.trim())} />;
    case "ordering":
      return <List items={content.items.filter((x) => x.trim())} ordered />;
    case "matching":
      return (
        <List
          items={content.pairs.filter((p) => p.left.trim()).map((p) => `${p.left} — ${p.right}`)}
        />
      );
    case "categorize":
      return (
        <List
          items={content.categories
            .filter((c) => c.name.trim())
            .map((c) => `${c.name}: ${c.items.filter((x) => x.trim()).join(", ")}`)}
        />
      );
    case "free_recall":
      return or(content.reference);
    case "image_occlusion":
      return <Picture content={content} reveal />;
  }
}

function List({ items, ordered = false }: { items: string[]; ordered?: boolean }) {
  if (!items.length) return <Empty />;
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag className={s.previewList}>
      {items.map((x, i) => (
        <li key={i}>
          <Matter inline text={x} />
        </li>
      ))}
    </Tag>
  );
}

function Picture({
  content,
  reveal,
}: {
  content: Extract<Content, { kind: "image_occlusion" }>;
  reveal: boolean;
}) {
  const mediaUrl = useMediaUrl();
  if (!content.image) return <Empty />;
  return (
    <>
      <Occlusion
        src={mediaUrl(content.image)}
        alt={t().occlusion.picture}
        regions={content.regions}
        reveal={reveal}
      />
      {!reveal && content.regions.length > 0 && (
        <p className={s.previewMeta}>{t().editor.nameParts}</p>
      )}
    </>
  );
}
