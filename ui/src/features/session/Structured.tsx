import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Choice, Matter } from "../../design-system/components";
import type { Category, Pair } from "../../lib/bindings";
import { itemsOf, moved } from "./session";
import s from "./Session.module.css";
import { t } from "../../i18n";

/**
 * Items to put in order: drag a row by its handle, or move it with the
 * arrow buttons. After checking, each row says whether it stands right.
 */
export function OrderingQuestion({
  items,
  order,
  onChange,
  checked,
}: {
  items: readonly string[];
  /** Item indices as the learner placed them. */
  order: readonly number[];
  onChange: (order: number[]) => void;
  checked: boolean;
}) {
  const rows = useRef(new Map<number, HTMLLIElement>());
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const [dragging, setDragging] = useState<number | null>(null);
  const focusAfter = useRef<{ item: number; by: -1 | 1 } | null>(null);

  // Keep the keyboard on the row just moved; at the top or bottom, on its other arrow.
  useLayoutEffect(() => {
    const f = focusAfter.current;
    if (!f) return;
    focusAfter.current = null;
    const same = buttons.current.get(`${f.item}:${f.by}`);
    (same && !same.disabled ? same : buttons.current.get(`${f.item}:${-f.by}`))?.focus();
  });

  const step = (pos: number, by: -1 | 1) => {
    const to = pos + by;
    if (to < 0 || to >= order.length) return;
    focusAfter.current = { item: order[pos] as number, by };
    onChange(moved(order, pos, to));
  };

  const startDrag = (e: ReactPointerEvent, item: number) => {
    if (checked || e.button !== 0) return;
    e.preventDefault();
    setDragging(item);
    let current = [...order];
    const onMove = (ev: PointerEvent) => {
      // The new place is after every other row whose middle the pointer has passed.
      const to = current.filter((other) => {
        const rect = other === item ? null : rows.current.get(other)?.getBoundingClientRect();
        return rect ? ev.clientY > rect.top + rect.height / 2 : false;
      }).length;
      const from = current.indexOf(item);
      if (to !== from) {
        current = moved(current, from, to);
        onChange(current);
      }
    };
    const onUp = () => {
      setDragging(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  return (
    <ol className={s.sortable} aria-label={t().session.order}>
      {order.map((item, pos) => {
        const text = items[item] ?? "";
        const state = checked ? (item === pos ? "right" : "wrong") : undefined;
        return (
          <li
            key={item}
            ref={(el) => {
              if (el) rows.current.set(item, el);
              else rows.current.delete(item);
            }}
            className={s.sortRow}
            data-state={state}
            data-dragging={dragging === item || undefined}
          >
            {!checked && (
              <span
                className={s.handle}
                aria-hidden
                onPointerDown={(e) => startDrag(e, item)}
                title={t().session.drag}
              >
                ⋮⋮
              </span>
            )}
            <span className={s.optionKey} aria-hidden>
              {pos + 1}
            </span>
            <Matter inline text={text} />
            {checked ? (
              <span className={s.mark}>
                {state === "right" ? t().session.inPlace : t().session.shouldBe(item + 1)}
              </span>
            ) : (
              <span className={s.moves}>
                {([-1, 1] as const).map((by) => (
                  <button
                    key={by}
                    type="button"
                    className={s.move}
                    ref={(el) => {
                      const k = `${item}:${by}`;
                      if (el) buttons.current.set(k, el);
                      else buttons.current.delete(k);
                    }}
                    disabled={pos + by < 0 || pos + by >= order.length}
                    aria-label={by < 0 ? t().session.up(text) : t().session.down(text)}
                    onClick={() => step(pos, by)}
                  >
                    {by < 0 ? "↑" : "↓"}
                  </button>
                ))}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Pairs to match: pick a row on the left, then its match on the right. A
 * match already used elsewhere swaps places, so nothing is lost.
 */
export function MatchingQuestion({
  pairs,
  rightOrder,
  chosen,
  onChange,
  checked,
}: {
  pairs: readonly Pair[];
  /** Display order of the right column, as pair indices. */
  rightOrder: readonly number[];
  /** For each left item, the pair index of the right item matched to it. */
  chosen: readonly (number | null)[];
  onChange: (chosen: (number | null)[]) => void;
  checked: boolean;
}) {
  const [active, setActive] = useState(0);

  const assign = (right: number) => {
    const next = [...chosen];
    const holder = next.indexOf(right);
    if (holder >= 0 && holder !== active) next[holder] = next[active] ?? null;
    next[active] = right;
    onChange(next);
    const open = next.findIndex((x, i) => x === null && i !== active);
    if (open >= 0) setActive(open);
  };

  return (
    <div className={s.matching}>
      <p className={s.visuallyHidden} id="matching-help">
        {t().session.matchHelp}
      </p>
      <ul className={s.matchLeft} aria-label={t().session.toMatch}>
        {pairs.map((p, i) => {
          const pick = chosen[i];
          const right = pick === null || pick === undefined ? null : pairs[pick];
          const state = checked ? (pick === i ? "right" : "wrong") : undefined;
          return (
            <li key={i}>
              <button
                type="button"
                className={s.matchRow}
                data-state={state}
                aria-pressed={checked ? undefined : active === i}
                aria-describedby="matching-help"
                disabled={checked}
                autoFocus={i === 0}
                onClick={() => setActive(i)}
              >
                <span className={s.matchText}>
                  <Matter inline text={p.left} />
                </span>
                <span className={s.matchSlot} data-empty={right ? undefined : true}>
                  {right ? <Matter inline text={right.right} /> : "?"}
                </span>
                {checked && state === "wrong" && (
                  <span className={s.matchFix}>
                    {t().session.rightIs} <Matter inline text={p.right} />
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {!checked && (
        <ul className={s.matchRight} aria-label={t().session.variants}>
          {rightOrder.map((r) => {
            const holder = chosen.indexOf(r);
            const pair = pairs[r];
            if (!pair) return null;
            return (
              <li key={r}>
                <button
                  type="button"
                  className={s.matchChip}
                  data-used={holder >= 0 || undefined}
                  onClick={() => assign(r)}
                  aria-label={
                    holder >= 0
                      ? t().session.taken(pair.right, pairs[holder]?.left ?? "")
                      : pair.right
                  }
                >
                  <Matter inline text={pair.right} />
                  {holder >= 0 && (
                    <span className={s.matchUsed} aria-hidden>
                      {holder + 1}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Items to sort into groups: for each, choose its group. After checking, wrong ones show the right group. */
export function CategorizeQuestion({
  categories,
  itemOrder,
  placement,
  onChange,
  checked,
}: {
  categories: readonly Category[];
  /** Display order, as indices into the flattened items. */
  itemOrder: readonly number[];
  placement: readonly (number | null)[];
  onChange: (placement: (number | null)[]) => void;
  checked: boolean;
}) {
  const items = itemsOf(categories);
  const options = categories.map((c, i) => ({ value: String(i), label: c.name }));
  return (
    <ul className={s.groups} aria-label={t().session.items}>
      {itemOrder.map((i) => {
        const item = items[i];
        if (!item) return null;
        const at = placement[i];
        if (checked) {
          const right = at === item.category;
          return (
            <li key={i} className={s.groupRow} data-state={right ? "right" : "wrong"}>
              <Matter inline text={item.text} />
              <span className={s.mark}>
                {right ? (
                  categories[item.category]?.name
                ) : (
                  <>
                    {at !== null && at !== undefined && <s>{categories[at]?.name}</s>}{" "}
                    {t().session.rightIs} {categories[item.category]?.name}
                  </>
                )}
              </span>
            </li>
          );
        }
        return (
          <li key={i} className={s.groupRow}>
            <Choice
              label={item.text}
              options={options}
              value={at === null || at === undefined ? null : String(at)}
              onChange={(v) => {
                const next = [...placement];
                next[i] = Number(v);
                onChange(next);
              }}
            />
          </li>
        );
      })}
    </ul>
  );
}
