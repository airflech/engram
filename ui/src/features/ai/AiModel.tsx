import { useEffect, useState, type FormEvent } from "react";
import { Button, Choice, RadioList, TextField } from "../../design-system/components";
import { t } from "../../i18n";
import { useBackend } from "../../lib/backend";
import type { AiSetup } from "../../lib/bindings";
import { aiProblem } from "./problem";
import { byId, CUSTOM, known, SERVICES } from "./services";
import s from "./Ai.module.css";

/** The model to start with where the service offers it. */
const SUGGESTED = "claude-opus-5-6";

/** Choose the AI service and model that write exercises. */
export function AiModel({ onConnected }: { onConnected?: (setup: AiSetup) => void }) {
  const backend = useBackend();
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState<AiSetup | null>(null);
  const [serviceId, setServiceId] = useState("claude");
  const [address, setAddress] = useState("");
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    backend.aiSetup().then(
      (setup) => {
        if (!live) return;
        setLoaded(true);
        setSaved(setup);
        if (!setup) return;
        setServiceId(known(setup.service).id);
        setAddress(setup.service.baseUrl);
        setModel(setup.model);
      },
      () => live && setLoaded(true),
    );
    return () => {
      live = false;
    };
  }, [backend]);

  if (!loaded) return null;
  const w = t().ai;
  const choice = byId(serviceId);
  const editable = choice.local || choice.id === CUSTOM;
  const service = {
    protocol: choice.protocol,
    baseUrl: (editable ? address.trim() : "") || choice.baseUrl,
  };
  const hasKey = saved?.hasKey && saved.service.baseUrl === service.baseUrl;
  const needsKey = !!choice.keys && !hasKey && !key.trim();
  const nameOf = (id: string) => byId(id).name ?? w.custom;

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    try {
      await work();
    } catch (error) {
      setProblem(aiProblem(error));
    } finally {
      setBusy(false);
    }
  };

  const find = (e: FormEvent) => {
    e.preventDefault();
    void attempt(async () => {
      const found = await backend.aiModels(service, key.trim() || null);
      setModels(found);
      if (!found.includes(model))
        setModel(
          found.includes(SUGGESTED) ? SUGGESTED : found.length === 1 ? (found[0] ?? "") : "",
        );
    });
  };

  const connect = () =>
    attempt(async () => {
      const kept = await backend.saveAi(service, model, key.trim() || null);
      const setup = await backend.aiSetup();
      setSaved(setup);
      setKey("");
      setModels(null);
      setNotice(kept ? null : w.keyNotKept);
      if (setup) onConnected?.(setup);
    });

  const disconnect = () =>
    attempt(async () => {
      await backend.forgetAi();
      setSaved(null);
      setKey("");
      setModel("");
      setModels(null);
    });

  // A full name shows the whole list again, to pick another one.
  const query = models?.includes(model) ? "" : model.trim().toLowerCase();
  const shown = models?.filter((m) => m.toLowerCase().includes(query)) ?? [];

  return (
    <section className={s.section} aria-labelledby="ai-title">
      <h2 id="ai-title" className={s.sectionTitle}>
        {w.model}
      </h2>
      <p className={s.note}>{w.modelNote}</p>
      {saved && (
        <div className={s.connected}>
          <p>{w.connected(saved.model, nameOf(known(saved.service).id))}</p>
          <Button variant="quiet" disabled={busy} onClick={() => void disconnect()}>
            {w.disconnect}
          </Button>
        </div>
      )}
      <form className={s.form} onSubmit={find}>
        <Choice
          label={w.service}
          options={SERVICES.map((x) => ({ value: x.id, label: x.name ?? w.custom }))}
          value={serviceId}
          onChange={(id) => {
            const same = saved && known(saved.service).id === id;
            setServiceId(id);
            setAddress(same ? saved.service.baseUrl : byId(id).baseUrl);
            setModel(same ? saved.model : "");
            setKey("");
            setModels(null);
            setProblem(null);
          }}
        />
        {editable && (
          <TextField
            label={w.address}
            type="url"
            placeholder="https://example.com/v1"
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
              setModels(null);
            }}
          />
        )}
        {choice.id === CUSTOM && <p className={s.note}>{w.addressHint}</p>}
        {choice.local ? (
          <p className={s.note}>{w.localNote(choice.name ?? "")}</p>
        ) : (
          <TextField
            label={choice.keys ? w.key : w.keyOptional}
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={hasKey ? w.keySaved : undefined}
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
              setModels(null);
            }}
          />
        )}
        {choice.keys && <p className={s.note}>{w.keyFrom(choice.keys)}</p>}
        <div>
          <Button
            type="submit"
            variant={models ? "quiet" : "graphite"}
            disabled={busy || needsKey || !service.baseUrl}
          >
            {busy && !models ? w.finding : w.findModels}
          </Button>
        </div>
      </form>
      {models && (
        <div className={s.form}>
          <TextField
            label={w.modelName}
            spellCheck={false}
            value={model}
            onChange={(e) => setModel(e.target.value)}
          />
          {models.length === 0 && <p className={s.note}>{w.noModels}</p>}
          {shown.length > 0 && (
            <RadioList
              label={w.models}
              options={shown.map((m) => ({ value: m, label: m }))}
              value={model}
              onChange={setModel}
            />
          )}
          <div>
            <Button disabled={busy || !model.trim()} onClick={() => void connect()}>
              {w.connect}
            </Button>
          </div>
        </div>
      )}
      {notice && (
        <p className={s.note} role="status">
          {notice}
        </p>
      )}
      {problem && (
        <p className={s.problem} role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
