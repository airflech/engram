import type { Route } from "../../app/navigation";
import type { TodaySummary } from "../../lib/bindings";

export interface Command {
  id: string;
  title: string;
  /** Where it belongs, shown beside the title, e.g. the path of a topic. */
  hint?: string;
  run: () => void;
}

const norm = (s: string) => s.toLocaleLowerCase("ru").replaceAll("ё", "е");

/** Commands whose title (or hint) has every word of the query; title starts first. */
export function search(commands: readonly Command[], query: string): Command[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...commands];
  const scored = commands.flatMap((c) => {
    const title = norm(c.title);
    const all = `${title} ${norm(c.hint ?? "")}`;
    if (!words.every((w) => all.includes(w))) return [];
    const first = words[0] ?? "";
    const score = title.startsWith(first)
      ? 0
      : title.split(/\s+/).some((t) => t.startsWith(first))
        ? 1
        : 2;
    return [{ c, score }];
  });
  return scored.sort((a, b) => a.score - b.score).map((x) => x.c);
}

/** Everything the palette can do, for the current library. */
export function commandsFor(
  summary: TodaySummary,
  go: (route: Route) => void,
  extra: { backup?: () => void } = {},
): Command[] {
  const out: Command[] = [
    { id: "today", title: "Сегодня", run: () => go({ name: "today" }) },
    { id: "stats", title: "Статистика", run: () => go({ name: "stats" }) },
    { id: "settings", title: "Настройки", run: () => go({ name: "settings" }) },
    { id: "import", title: "Импортировать пакет", run: () => go({ name: "import" }) },
  ];
  if (summary.dueCount > 0)
    out.unshift({ id: "start", title: "Начать повторение", run: () => go({ name: "session" }) });
  if (summary.mistakes > 0)
    out.push({
      id: "mistakes",
      title: "Разобрать ошибки",
      run: () => go({ name: "session", source: { type: "mistakes" } }),
    });
  if (extra.backup)
    out.push({ id: "backup", title: "Сохранить копию библиотеки", run: extra.backup });
  for (const space of summary.spaces) {
    const names = new Map(space.decks.map((d) => [d.id, d]));
    for (const d of space.decks) {
      const path: string[] = [space.name];
      for (let p = d.parentId; p !== null; p = names.get(p)?.parentId ?? null) {
        const parent = names.get(p);
        if (!parent) break;
        path.splice(1, 0, parent.name);
      }
      const hint = path.join(" › ");
      out.push(
        { id: `deck-${d.id}`, title: d.name, hint, run: () => go({ name: "deck", deckId: d.id }) },
        {
          id: `add-${d.id}`,
          title: `Добавить упражнение в «${d.name}»`,
          hint,
          run: () => go({ name: "new-exercise", deckId: d.id }),
        },
        {
          id: `exam-${d.id}`,
          title: `Повторить всю тему «${d.name}»`,
          hint,
          run: () => go({ name: "session", source: { type: "deck", deckId: d.id } }),
        },
      );
    }
  }
  return out;
}
