import { useEffect, useState, type FormEvent } from "react";
import { useNavigation } from "../../app/navigation";
import { Button, Progress, TextArea, TextField } from "../../design-system/components";
import { t } from "../../i18n";
import { ApiError } from "../../lib/api";
import { useBackend } from "../../lib/backend";
import type { AiSetup, ImportPreview } from "../../lib/bindings";
import { fullPrompt } from "../import/aiPrompt";
import { Review } from "../import/Review";
import { AiModel } from "./AiModel";
import { aiProblem } from "./problem";
import { hostOf } from "./services";
import s from "./Ai.module.css";

const MAX = 200;

/** Ask the connected model for exercises, check them and add them. */
export function GenerateScreen() {
  const backend = useBackend();
  const { go } = useNavigation();
  // Undefined until known, so the page does not flash the wrong half.
  const [setup, setSetup] = useState<AiSetup | null | undefined>(undefined);
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState("30");
  const [material, setMaterial] = useState("");
  const [written, setWritten] = useState<number | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    backend.aiSetup().then(
      (x) => live && setSetup(x),
      () => live && setSetup(null),
    );
    return () => {
      live = false;
      // Nobody is left to see the answer, so do not pay for it.
      backend.aiStop().catch(() => {});
    };
  }, [backend]);

  const w = t().ai;
  const wanted = Math.min(MAX, Math.max(1, Number.parseInt(count, 10) || 30));

  const generate = async (e: FormEvent) => {
    e.preventDefault();
    if (!topic.trim() && !material.trim()) return setProblem(w.noTopic);
    setProblem(null);
    setWritten(0);
    try {
      setPreview(await backend.aiGenerate(fullPrompt(topic, wanted, material), setWritten));
    } catch (error) {
      if (!(error instanceof ApiError && error.kind === "stopped")) setProblem(aiProblem(error));
    } finally {
      setWritten(null);
    }
  };

  if (setup === undefined) return null;

  if (preview)
    return (
      <Review
        preview={preview}
        backLabel={w.again}
        moreLabel={w.more}
        onBack={(reason) => {
          setPreview(null);
          setProblem(reason ?? null);
        }}
      />
    );

  if (setup === null)
    return (
      <div className={s.page}>
        <h1 className={s.title}>{w.title}</h1>
        <p className={s.lead}>{w.connectLead}</p>
        <AiModel onConnected={setSetup} />
      </div>
    );

  if (written !== null)
    return (
      <div className={s.page}>
        <h1 className={s.title}>{topic.trim() || w.progress}</h1>
        <p className={s.lead} role="status">
          {written ? w.written(Math.min(written, wanted), wanted) : w.thinking}
        </p>
        <div className={s.progress}>
          <Progress value={written} max={wanted} label={w.progress} />
        </div>
        <p className={s.note}>{w.wait}</p>
        <div className={s.actions}>
          <Button variant="quiet" onClick={() => void backend.aiStop()}>
            {w.stop}
          </Button>
        </div>
      </div>
    );

  return (
    <div className={s.page}>
      <h1 className={s.title}>{w.title}</h1>
      <p className={s.lead}>{w.lead}</p>
      <form className={s.form} onSubmit={(e) => void generate(e)}>
        <div className={s.pair}>
          <TextField
            label={w.topic}
            placeholder={w.topicPlaceholder}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
          />
          <TextField
            label={w.count}
            type="number"
            min={1}
            max={MAX}
            value={count}
            onChange={(e) => setCount(e.target.value)}
          />
        </div>
        <TextArea
          label={w.material}
          hint={w.materialHint}
          matter
          rows={6}
          value={material}
          onChange={(e) => setMaterial(e.target.value)}
        />
        {problem && (
          <p className={s.problem} role="alert">
            {problem}
          </p>
        )}
        <div className={s.actions}>
          <Button type="submit">{w.run}</Button>
          <Button variant="quiet" onClick={() => go({ name: "settings" })}>
            {w.change}
          </Button>
        </div>
        <p className={s.note}>{w.sentTo(setup.model, hostOf(setup.service))}</p>
      </form>
    </div>
  );
}
