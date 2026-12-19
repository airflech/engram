import { useCallback, useEffect, useState } from "react";
import { useNavigation } from "../../app/navigation";
import type { Stats } from "../../lib/bindings";
import { useBackend } from "../../lib/backend";
import { useLibrary } from "../library/library";
import { StatsScreen } from "./StatsScreen";

export function StatsRoute({ now }: { now: () => Date }) {
  const backend = useBackend();
  const { refresh } = useLibrary();
  const { go } = useNavigation();
  const [stats, setStats] = useState<Stats | "loading" | "error">("loading");
  const load = useCallback(
    () =>
      backend.stats(now()).then(
        (st) => setStats(st),
        () => setStats("error"),
      ),
    [backend, now],
  );
  useEffect(() => {
    void load();
  }, [load]);

  if (stats === "loading") return <p role="status">Считаем…</p>;
  if (stats === "error") return <p role="alert">Не удалось посчитать статистику.</p>;
  return (
    <StatsScreen
      stats={stats}
      today={now()}
      onMistakes={() => go({ name: "session", source: { type: "mistakes" } })}
      onGoal={async (goal) => {
        await backend.setDailyGoal(goal);
        await Promise.all([load(), refresh()]);
      }}
    />
  );
}
