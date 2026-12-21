import { useCallback, useState } from "react";
import { useNavigation } from "../../app/navigation";
import { Button, TextField } from "../../design-system/components";
import { useBackend } from "../../lib/backend";
import { previewText } from "../../lib/exercise";
import { useLibrary } from "../library/library";
import { nameError } from "../library/messages";
import { toTodayView } from "./model";
import { TodayEmpty, TodayScreen } from "./TodayScreen";
import s from "./TodayScreen.module.css";
import { t } from "../../i18n";

/** Today: what to review, or how to start when the library is empty. */
export function TodayRoute({ now }: { now: () => Date }) {
  const { state, refresh } = useLibrary();
  const [creating, setCreating] = useState(false);
  const { go } = useNavigation();
  const backend = useBackend();
  const describe = useCallback(
    async (id: number) => previewText((await backend.getExercise(id)).exercise),
    [backend],
  );
  if (state.status !== "ready") return null;
  const { summary } = state;
  const hasTopics = summary.spaces.some((sp) => sp.decks.length > 0);

  if (hasTopics) {
    const today = toTodayView(summary, now());
    return (
      <TodayScreen
        today={today}
        {...(today.dueCount > 0 && { onStart: () => go({ name: "session" }) })}
        {...(today.portion.more > 0 && {
          onMore: () => go({ name: "session", source: { type: "more" } }),
        })}
        onPortion={async (minutes) => {
          await backend.setPortion(minutes);
          await refresh();
        }}
        describe={describe}
        onTopic={(deckId) => go({ name: "deck", deckId })}
        onWaiting={() => go({ name: "waiting" })}
        onMistakes={() => go({ name: "session", source: { type: "mistakes" } })}
      />
    );
  }
  if (creating) return <FirstTopic onCancel={() => setCreating(false)} />;
  return <TodayEmpty date={now()} onCreate={() => setCreating(true)} />;
}

/** Create a space and its first topic in one step. */
function FirstTopic({ onCancel }: { onCancel: () => void }) {
  const backend = useBackend();
  const { state, refresh } = useLibrary();
  const { go } = useNavigation();
  const existing = state.status === "ready" ? state.summary.spaces[0] : undefined;
  const [space, setSpace] = useState("");
  const [topic, setTopic] = useState("");
  const [errors, setErrors] = useState<{ space?: string; topic?: string }>({});
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const missing = {
      ...(!existing && !space.trim() && { space: t().today.nameSpace }),
      ...(!topic.trim() && { topic: t().today.nameTopic }),
    };
    setErrors(missing);
    if (Object.keys(missing).length) return;
    setBusy(true);
    let spaceId = existing?.id;
    try {
      spaceId ??= await backend.createSpace(space);
    } catch (error) {
      setErrors({ space: nameError(error, "space") });
      setBusy(false);
      return;
    }
    try {
      const deckId = await backend.createDeck(spaceId, null, topic);
      await refresh();
      go({ name: "deck", deckId });
    } catch (error) {
      await refresh();
      setErrors({ topic: nameError(error, "deck") });
      setBusy(false);
    }
  };

  return (
    <form
      className={s.today}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h1 className={s.headline}>{t().today.firstTopic}</h1>
      <p className={s.lead}>{t().today.firstTopicLead}</p>
      <div className={s.form}>
        {existing ? (
          <p className={s.note}>{t().today.spaceIs(existing.name)}</p>
        ) : (
          <TextField
            label={t().today.space}
            placeholder={t().today.spacePlaceholder}
            value={space}
            error={errors.space}
            onChange={(e) => setSpace(e.target.value)}
            autoFocus
          />
        )}
        <TextField
          label={t().today.topic}
          placeholder={t().today.topicPlaceholder}
          value={topic}
          error={errors.topic}
          onChange={(e) => setTopic(e.target.value)}
          autoFocus={Boolean(existing)}
        />
      </div>
      <div className={s.actions}>
        <Button type="submit" disabled={busy}>
          {t().common.create}
        </Button>
        <Button variant="quiet" onClick={onCancel}>
          {t().common.cancel}
        </Button>
      </div>
    </form>
  );
}
