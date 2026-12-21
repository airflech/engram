import type { CSSProperties, ReactNode } from "react";
import type { Ink } from "../ink";
import { retentionLabel, type Retention } from "../retention";
import { MiniPrint } from "./MiniPrint";
import s from "./TopicItem.module.css";
import { t } from "../../i18n";

export interface TopicItemProps {
  name: string;
  /** Exercises due today. */
  due: number;
  /** Average predicted recall of the topic, 0..1. Drives how whole its print is. `null` until anything in it was reviewed. */
  retention: Retention | null;
  ink: Ink;
  /** Nesting depth in the topic tree, from 0. */
  depth?: number;
  current?: boolean;
  onSelect?: () => void;
  /** Controls shown at the row's end on hover and focus, e.g. a menu. */
  actions?: ReactNode;
}

/**
 * A topic in the sidebar. Its print crumbles into dots as the topic is
 * forgotten, so what needs review shows without reading numbers.
 */
export function TopicItem({
  name,
  due,
  retention,
  ink,
  depth = 0,
  current = false,
  onSelect,
  actions,
}: TopicItemProps) {
  const style = { "--depth": depth } as CSSProperties;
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
        <MiniPrint ink={ink} retention={retention} className={s.print} />
        <span className={s.name}>{name}</span>
        {due > 0 && <span className={s.due}>{due}</span>}
      </button>
      {actions && <div className={s.actions}>{actions}</div>}
    </li>
  );
}
