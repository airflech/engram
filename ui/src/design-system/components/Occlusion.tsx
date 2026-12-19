import type { ReactNode } from "react";
import type { Region } from "../../lib/bindings";
import s from "./Occlusion.module.css";
import { regionStyle } from "./regionStyle";
import { t } from "../../i18n";

export interface OcclusionProps {
  src: string;
  /** What the picture shows, for screen readers. */
  alt: string;
  regions: readonly Region[];
  /** Show the labels instead of numbers. */
  reveal?: boolean;
  className?: string | undefined;
  /** Extra layers over the picture, such as editing handles. */
  children?: ReactNode;
}

/** A picture with numbered cards over the parts to recall; revealed, the cards show their labels. */
export function Occlusion({
  src,
  alt,
  regions,
  reveal = false,
  className,
  children,
}: OcclusionProps) {
  return (
    <figure className={[s.root, className].filter(Boolean).join(" ")}>
      <img className={s.picture} src={src} alt={alt} draggable={false} />
      <ol className={s.masks} aria-label={reveal ? t().occlusion.labels : t().occlusion.hidden}>
        {regions.map((r, i) => (
          <li
            key={i}
            className={s.mask}
            data-reveal={reveal ? "" : undefined}
            style={regionStyle(r)}
          >
            <span className={s.tag}>{reveal ? r.label || "—" : i + 1}</span>
          </li>
        ))}
      </ol>
      {children}
    </figure>
  );
}
