import { useEffect, useState } from "react";
import { useNavigation } from "../../app/navigation";
import { Button, Checkbox, Choice } from "../../design-system/components";
import { t } from "../../i18n";
import { useBackend } from "../../lib/backend";
import type { Connection, DeckId, McpAccess } from "../../lib/bindings";
import { useLibrary } from "../library/library";
import s from "../settings/Settings.module.css";
import a from "./Assistant.module.css";
import { Additions } from "./Additions";
import { TopicPicker } from "./TopicPicker";

/** Settings of what AI programs may do with the library over MCP. */
export function ConnectProgram() {
  const backend = useBackend();
  const { state } = useLibrary();
  const { go } = useNavigation();
  const [access, setAccess] = useState<McpAccess | null>(null);
  const [connection, setConnection] = useState<Connection | null>(null);
  /** The choice of topics to come back to after trying the whole library. */
  const [earlier, setEarlier] = useState<DeckId[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);

  // Restoring a backup may switch access off, so look again when the library changes.
  const summary = state.status === "ready" ? state.summary : null;
  useEffect(() => {
    let live = true;
    Promise.all([backend.mcpAccess(), backend.mcpConnection()]).then(
      ([found, how]) => {
        if (!live) return;
        setAccess(found);
        setConnection(how);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [backend, summary]);

  if (!access || !summary) return null;
  const w = t().mcp;

  const change = async (part: Partial<McpAccess>) => {
    const next = { ...access, ...part };
    setBusy(true);
    setProblem(false);
    try {
      await backend.setMcpAccess(next);
      setAccess(next);
    } catch {
      setProblem(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={s.section} aria-labelledby="mcp-title">
      <h2 id="mcp-title" className={s.title}>
        {w.title}
      </h2>
      <p className={s.note}>{w.note}</p>
      <p className={s.note}>{w.privacy}</p>
      <div className={a.options}>
        <Checkbox
          checked={access.enabled}
          disabled={busy}
          onChange={(e) => void change({ enabled: e.target.checked })}
        >
          {w.allow}
        </Checkbox>
        {access.enabled && (
          <>
            <div className={a.part}>
              <Choice
                label={w.scope}
                options={[
                  { value: "all", label: w.wholeLibrary },
                  { value: "chosen", label: w.chosenTopics },
                ]}
                value={access.topics ? "chosen" : "all"}
                onChange={(value) => {
                  if (access.topics) setEarlier(access.topics);
                  void change({ topics: value === "all" ? null : earlier });
                }}
              />
              {access.topics && (
                <>
                  <TopicPicker
                    spaces={summary.spaces}
                    chosen={access.topics}
                    disabled={busy}
                    onChange={(topics) => void change({ topics })}
                  />
                  <p className={s.note}>{access.topics.length ? w.chosenNote : w.noneChosen}</p>
                </>
              )}
            </div>
            <div className={a.part}>
              <Checkbox
                checked={access.reviewFirst}
                disabled={busy}
                onChange={(e) => void change({ reviewFirst: e.target.checked })}
              >
                {w.reviewFirst}
              </Checkbox>
              <p className={s.note}>{w.reviewNote}</p>
            </div>
          </>
        )}
      </div>
      {problem && (
        <p className={s.status} role="alert">
          {w.saveFailed}
        </p>
      )}
      {access.enabled && connection && <HowToConnect connection={connection} />}
      {summary.waiting.batches > 0 && (
        <Button className={s.action} variant="quiet" onClick={() => go({ name: "waiting" })}>
          {w.toWaiting}
        </Button>
      )}
      <Additions />
    </section>
  );
}

function HowToConnect({ connection }: { connection: Connection }) {
  const w = t().mcp;
  if (connection.temporary)
    return (
      <div className={a.options}>
        <p className={a.warning}>{w.temporary}</p>
      </div>
    );
  return (
    <div className={a.options}>
      <div className={a.part}>
        <h3 className={a.partTitle}>{w.howTo}</h3>
        <p className={s.note}>{w.configNote}</p>
        <Snippet text={connection.config} copy={w.copyConfig} />
      </div>
      {connection.command && (
        <div className={a.part}>
          <h3 className={a.partTitle}>Claude Code</h3>
          <p className={s.note}>{w.commandNote}</p>
          <Snippet text={connection.command} copy={w.copyCommand} />
        </div>
      )}
    </div>
  );
}

function Snippet({ text, copy }: { text: string; copy: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <>
      <pre className={a.code}>{text}</pre>
      <Button
        variant="quiet"
        onClick={() =>
          void navigator.clipboard.writeText(text).then(
            () => setState("copied"),
            () => setState("failed"),
          )
        }
      >
        {copy}
      </Button>
      {state !== "idle" && (
        <p className={s.status} role={state === "failed" ? "alert" : "status"}>
          {state === "failed" ? t().mcp.copyFailed : t().mcp.copied}
        </p>
      )}
    </>
  );
}
