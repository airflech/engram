import type { CSSProperties, ReactNode } from "react";
import { palettes } from "../palette";
import { retentionInk, retentionLabel, type Retention } from "../retention";
import s from "./TopicItem.module.css";
import { t } from "../../i18n";

export interface TopicItemProps {
  name: string;
  /** Exercises due today. */
  due: number;
  /** Average predicted recall of the topic, 0..1. Drives the ink fade. `null` until anything in it was reviewed. */
  retention: Retention | null;
  /** Nesting depth in the topic tree, from 0. */
  depth?: number;
  current?: boolean;
  onSelect?: () => void;
  /** Controls shown at the row's end on hover and focus, e.g. a menu. */
  actions?: ReactNode;
}

/**
 * A topic in the sidebar. Its name is written in ink that fades as the
 * topic is forgotten, so what needs review shows without reading numbers.
 */
export function TopicItem({
  name,
  due,
  retention,
  depth = 0,
  current = false,
  onSelect,
  actions,
}: TopicItemProps) {
  // A topic nothing was learned in yet is written in plain text: not faded, not fresh ink.
  const style = {
    "--retention-light":
      retention === null ? palettes.light.text : retentionInk(retention, palettes.light),
    "--retention-dark":
      retention === null ? palettes.dark.text : retentionInk(retention, palettes.dark),
    "--depth": depth,
  } as CSSProperties;
  const state = retention === null ? t().retention.fresh : retentionLabel(retention);
  return (
    <li className={s.item} style={style} data-nested={depth > 0 ? "" : undefined}>
      <button
        type="button"
        className={s.button}
        aria-current={current ? "page" : undefined}
        aria-label={t().retention.topicItem(name, state, due)}
        onClick={onSelect}
      >
        <span className={s.name}>{name}</span>
        {due > 0 && <span className={s.due}>{due}</span>}
      </button>
      {actions && <div className={s.actions}>{actions}</div>}
    </li>
  );
}
