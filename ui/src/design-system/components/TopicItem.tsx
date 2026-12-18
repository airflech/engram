import type { CSSProperties } from "react";
import { palettes } from "../palette";
import { retentionInk, retentionLabel, type Retention } from "../retention";
import s from "./TopicItem.module.css";

export interface TopicItemProps {
  name: string;
  /** Exercises due today. */
  due: number;
  /** Average predicted recall of the topic, 0..1. Drives the ink fade. */
  retention: Retention;
  /** Nesting depth in the topic tree, from 0. */
  depth?: number;
  current?: boolean;
  onSelect?: () => void;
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
}: TopicItemProps) {
  const style = {
    "--retention-light": retentionInk(retention, palettes.light),
    "--retention-dark": retentionInk(retention, palettes.dark),
    "--depth": depth,
  } as CSSProperties;
  return (
    <li className={s.item} style={style} data-nested={depth > 0 ? "" : undefined}>
      <button
        type="button"
        className={s.button}
        aria-current={current ? "page" : undefined}
        aria-label={`${name}: ${retentionLabel(retention)}, на сегодня ${due}`}
        onClick={onSelect}
      >
        <span className={s.name}>{name}</span>
        {due > 0 && <span className={s.due}>{due}</span>}
      </button>
    </li>
  );
}
