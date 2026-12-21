import { useCallback, useEffect, useState } from "react";
import { useNavigation } from "../../app/navigation";
import type { Stats } from "../../lib/bindings";
import { useBackend } from "../../lib/backend";
import { useLibrary } from "../library/library";
import { growthOf } from "./growth";
import { StatsScreen } from "./StatsScreen";
import { t } from "../../i18n";

export function StatsRoute({ now }: { now: () => Date }) {
  const backend = useBackend();
  const { state, refresh } = useLibrary();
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

  if (stats === "loading") return <p role="status">{t().stats.loading}</p>;
  if (stats === "error") return <p role="alert">{t().stats.failed}</p>;
  return (
    <StatsScreen
      stats={stats}
      today={now()}
      growth={state.status === "ready" ? growthOf(state.summary, now()) : []}
      onMistakes={() => go({ name: "session", source: { type: "mistakes" } })}
      onGoal={async (goal) => {
        await backend.setDailyGoal(goal);
        await Promise.all([load(), refresh()]);
      }}
    />
  );
}
