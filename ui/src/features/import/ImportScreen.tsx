import { useState, type DragEvent } from "react";
import { useNavigation } from "../../app/navigation";
import { Button, TextArea, TextField } from "../../design-system/components";
import { ApiError } from "../../lib/api";
import { useBackend } from "../../lib/backend";
import type { ImportPreview } from "../../lib/bindings";
import { aiPrompt } from "./aiPrompt";
import { Review } from "./Review";
import { capitalized } from "./words";
import s from "./Import.module.css";
import { t } from "../../i18n";

const ACCEPT = ".engram,.json,.apkg,.colpkg,.csv,.tsv,.txt";
/** The learner's words for why a file could not be read. */
function readError(error: unknown): string {
  if (error instanceof ApiError && error.kind === "bad_pack") {
    return `${capitalized(error.message)}.`;
  }
  return t().import.readFailed;
}

/** Bring exercises in: a file, or what an AI chat wrote from our request. */
export function ImportScreen() {
  const backend = useBackend();
  const { go } = useNavigation();
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [pasted, setPasted] = useState("");
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState("30");
  const [copied, setCopied] = useState(false);

  const read = async (load: () => Promise<ImportPreview>) => {
    setBusy(true);
    setProblem(null);
    try {
      setPreview(await load());
    } catch (error) {
      setProblem(readError(error));
    } finally {
      setBusy(false);
    }
  };

  const onFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file) void read(() => backend.readImport(file));
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    onFiles(e.dataTransfer.files);
  };

  const copyPrompt = async () => {
    const n = Math.min(200, Math.max(1, Number.parseInt(count, 10) || 30));
    try {
      await navigator.clipboard.writeText(aiPrompt(topic, n));
      setCopied(true);
    } catch {
      setProblem(t().import.copyFailed);
    }
  };

  const alert = problem && (
    <p className={s.problem} role="alert">
      {problem}
    </p>
  );

  if (preview)
    return (
      <Review
        preview={preview}
        backLabel={t().import.pickOther}
        moreLabel={t().import.more}
        onBack={(reason) => {
          setPreview(null);
          setProblem(reason ?? null);
        }}
      />
    );

  return (
    <div className={s.page}>
      <h1 className={s.title}>{t().import.title}</h1>
      <p className={s.lead}>{t().import.lead}</p>

      <section className={s.section} aria-labelledby="import-file">
        <h2 id="import-file" className={s.sectionTitle}>
          {t().import.fromFile}
        </h2>
        <div
          className={s.drop}
          data-dragging={dragging || undefined}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <label className={s.pick}>
            <input
              className={s.file}
              type="file"
              accept={ACCEPT}
              disabled={busy}
              onChange={(e) => {
                onFiles(e.target.files);
                e.target.value = "";
              }}
            />
            {t().import.pickFile}
          </label>
          <span className={s.dropHint}>{t().import.orDrop}</span>
          <ul className={s.formats}>
            <li>{t().import.formatEngram}</li>
            <li>{t().import.formatAnki}</li>
            <li>{t().import.formatCsv}</li>
          </ul>
        </div>
      </section>

      <section className={s.section} aria-labelledby="import-ai">
        <h2 id="import-ai" className={s.sectionTitle}>
          {t().import.withAi}
        </h2>
        <p className={s.note}>{t().import.aiInApp}</p>
        <div className={s.inApp}>
          <Button onClick={() => go({ name: "generate" })}>{t().ai.title}</Button>
        </div>
        <ol className={s.steps}>
          <li>
            <p>{t().import.aiLead}</p>
            <div className={s.promptFields}>
              <TextField
                label={t().import.topic}
                placeholder={t().import.topicPlaceholder}
                value={topic}
                onChange={(e) => {
                  setTopic(e.target.value);
                  setCopied(false);
                }}
              />
              <TextField
                label={t().import.count}
                type="number"
                min={1}
                max={200}
                value={count}
                onChange={(e) => {
                  setCount(e.target.value);
                  setCopied(false);
                }}
                className={s.count}
              />
            </div>
            <Button variant="graphite" onClick={() => void copyPrompt()}>
              {copied ? t().import.copied : t().import.copy}
            </Button>
          </li>
          <li>
            <p>{t().import.pasteLead}</p>
            <TextArea
              label={t().import.aiAnswer}
              matter
              rows={5}
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
            />
            <Button
              disabled={busy || !pasted.trim()}
              onClick={() => void read(() => backend.readImportText(pasted))}
            >
              {t().common.check}
            </Button>
          </li>
        </ol>
      </section>
      {alert}
      {busy && <p role="status">{t().import.reading}</p>}
    </div>
  );
}
