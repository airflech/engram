import "katex/dist/katex.min.css";
import { useMemo } from "react";
import { renderMarkdown, renderMarkdownInline } from "../../lib/markdown";
import { useMediaUrl } from "../../lib/mediaUrl";
import s from "./Matter.module.css";

export interface MatterProps {
  /** Markdown with `$…$` formulas. */
  text: string;
  /** One line: no paragraphs, rendered in a span. */
  inline?: boolean;
  className?: string | undefined;
}

/** The learner's material, in the material typeface, with Markdown and formulas. */
export function Matter({ text, inline = false, className }: MatterProps) {
  const media = useMediaUrl();
  const html = useMemo(
    () => (inline ? renderMarkdownInline(text, media) : renderMarkdown(text, media)),
    [text, inline, media],
  );
  const cls = [s.matter, className].filter(Boolean).join(" ");
  // Safe: renderMarkdown escapes HTML and renders no links, no outside pictures and no trusted TeX.
  return inline ? (
    <span className={cls} dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <div className={cls} dangerouslySetInnerHTML={{ __html: html }} />
  );
}
