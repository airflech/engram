import { Fragment, useState, type ReactNode } from "react";
import { useNavigation } from "../../app/navigation";
import {
  Button,
  Dialog,
  InlineName,
  Kbd,
  Menu,
  RadioList,
  TopicItem,
} from "../../design-system/components";
import { withMod } from "../../lib/keys";
import { useBackend } from "../../lib/backend";
import type { DeckId, DeckSummary, ExportTarget, SpaceId, SpaceSummary } from "../../lib/bindings";
import { useLibrary } from "./library";
import { actionError, nameError } from "./messages";
import { childrenOf, deletionImpact, moveTargets, subtree } from "./tree";
import { exercisesCount, subtopicsCount } from "./words";
import s from "./Sidebar.module.css";
import { t } from "../../i18n";

type Editing =
  | { type: "new-space" }
  | { type: "rename-space"; id: SpaceId }
  | { type: "new-deck"; spaceId: SpaceId; parentId: DeckId | null }
  | { type: "rename-deck"; id: DeckId };

type Pending =
  | { type: "delete-space"; space: SpaceSummary }
  | { type: "delete-deck"; space: SpaceSummary; deck: DeckSummary }
  | { type: "move-deck"; space: SpaceSummary; deck: DeckSummary };

const ROOT = "root";

/** The topic tree with everything needed to grow and tidy it. */
export function Sidebar() {
  const backend = useBackend();
  const { state, refresh } = useLibrary();
  const { route, go } = useNavigation();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [moveTo, setMoveTo] = useState<string>(ROOT);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (state.status !== "ready") return null;
  const spaces = state.summary.spaces;
  const currentDeck = "deckId" in route ? route.deckId : undefined;

  /** Run a change, then reload; names fail into the inline field instead. */
  const save = async (change: () => Promise<unknown>, what: "space" | "deck") => {
    try {
      await change();
    } catch (error) {
      throw new Error(nameError(error, what), { cause: error });
    }
    setEditing(null);
    await refresh();
  };

  const act = async (change: () => Promise<unknown>) => {
    setPending(null);
    try {
      await change();
      setProblem(null);
    } catch (error) {
      setProblem(actionError(error));
    }
    await refresh();
  };

  const exportPack = async (target: ExportTarget) => {
    setNotice(null);
    try {
      const saved = await backend.exportPack(target);
      setProblem(null);
      if (saved) setNotice(t().sidebar.saved(saved));
    } catch {
      setProblem(t().sidebar.saveFailed);
    }
  };

  const newDeckRow = (space: SpaceSummary, parentId: DeckId | null, depth: number): ReactNode =>
    editing?.type === "new-deck" &&
    editing.spaceId === space.id &&
    editing.parentId === parentId ? (
      <li className={s.editRow}>
        <InlineName
          label={parentId === null ? t().sidebar.newTopicName : t().sidebar.newSubtopicName}
          placeholder={parentId === null ? t().sidebar.newTopic : t().sidebar.newSubtopic}
          depth={depth}
          onCancel={() => setEditing(null)}
          onSubmit={(name) =>
            save(async () => {
              const id = await backend.createDeck(space.id, parentId, name);
              go({ name: "deck", deckId: id });
            }, "deck")
          }
        />
      </li>
    ) : null;

  const deckRows = (space: SpaceSummary, parentId: DeckId | null): ReactNode[] =>
    childrenOf(space, parentId).map((deck) => (
      <Fragment key={deck.id}>
        {editing?.type === "rename-deck" && editing.id === deck.id ? (
          <li className={s.editRow}>
            <InlineName
              label={t().sidebar.renameTopic(deck.name)}
              initial={deck.name}
              depth={deck.depth}
              onCancel={() => setEditing(null)}
              onSubmit={(name) => save(() => backend.renameDeck(deck.id, name), "deck")}
            />
          </li>
        ) : (
          <TopicItem
            name={deck.name}
            due={deck.due}
            retention={deck.retention}
            ink={deck.ink}
            depth={deck.depth}
            current={deck.id === currentDeck}
            onSelect={() => go({ name: "deck", deckId: deck.id })}
            actions={
              <Menu
                label={t().sidebar.topicActions(deck.name)}
                items={[
                  {
                    label: t().sidebar.addSubtopic,
                    onSelect: () =>
                      setEditing({ type: "new-deck", spaceId: space.id, parentId: deck.id }),
                  },
                  {
                    label: t().sidebar.rename,
                    onSelect: () => setEditing({ type: "rename-deck", id: deck.id }),
                  },
                  {
                    label: t().sidebar.move,
                    onSelect: () => {
                      setMoveTo(deck.parentId === null ? ROOT : String(deck.parentId));
                      setPending({ type: "move-deck", space, deck });
                    },
                  },
                  {
                    label: t().sidebar.saveToFile,
                    onSelect: () => void exportPack({ type: "deck", id: deck.id }),
                  },
                  {
                    label: t().sidebar.deleteMenu,
                    danger: true,
                    onSelect: () => setPending({ type: "delete-deck", space, deck }),
                  },
                ]}
              />
            }
          />
        )}
        {deckRows(space, deck.id)}
        {newDeckRow(space, deck.id, deck.depth + 1)}
      </Fragment>
    ));

  return (
    <div className={s.sidebar}>
      <div className={s.views}>
        <button
          type="button"
          className={s.today}
          aria-current={route.name === "today" ? "page" : undefined}
          onClick={() => go({ name: "today" })}
        >
          {t().sidebar.today}
        </button>
        <button
          type="button"
          className={s.today}
          aria-current={route.name === "stats" ? "page" : undefined}
          onClick={() => go({ name: "stats" })}
        >
          {t().sidebar.stats}
        </button>
        {state.summary.waiting.batches > 0 && (
          <button
            type="button"
            className={s.today}
            aria-current={route.name === "waiting" ? "page" : undefined}
            onClick={() => go({ name: "waiting" })}
          >
            {t().waiting.title}
            <span className={s.count}>
              {state.summary.waiting.exercises || state.summary.waiting.batches}
            </span>
          </button>
        )}
      </div>

      {spaces.map((space) => (
        <section key={space.id} className={s.space} aria-labelledby={`space-${space.id}`}>
          {editing?.type === "rename-space" && editing.id === space.id ? (
            <InlineName
              label={t().sidebar.renameSpace(space.name)}
              initial={space.name}
              onCancel={() => setEditing(null)}
              onSubmit={(name) => save(() => backend.renameSpace(space.id, name), "space")}
            />
          ) : (
            <div className={s.spaceHead}>
              <h2 id={`space-${space.id}`} className={s.spaceName}>
                {space.name}
              </h2>
              <Menu
                className={s.spaceMenu}
                label={t().sidebar.spaceActions(space.name)}
                items={[
                  {
                    label: t().sidebar.addTopic,
                    onSelect: () =>
                      setEditing({ type: "new-deck", spaceId: space.id, parentId: null }),
                  },
                  {
                    label: t().sidebar.rename,
                    onSelect: () => setEditing({ type: "rename-space", id: space.id }),
                  },
                  ...(space.decks.length > 0
                    ? [
                        {
                          label: t().sidebar.saveToFile,
                          onSelect: () => void exportPack({ type: "space", id: space.id }),
                        },
                      ]
                    : []),
                  {
                    label: t().sidebar.deleteMenu,
                    danger: true,
                    onSelect: () => setPending({ type: "delete-space", space }),
                  },
                ]}
              />
            </div>
          )}
          <ul className={s.list}>
            {deckRows(space, null)}
            {newDeckRow(space, null, 0)}
          </ul>
          {space.decks.length === 0 &&
            !(editing?.type === "new-deck" && editing.spaceId === space.id) && (
              <button
                type="button"
                className={s.add}
                onClick={() => setEditing({ type: "new-deck", spaceId: space.id, parentId: null })}
              >
                {t().sidebar.addFirstTopic}
              </button>
            )}
        </section>
      ))}

      {problem && (
        <p className={s.problem} role="alert">
          {problem}
        </p>
      )}
      {notice && (
        <p className={s.notice} role="status">
          {notice}
        </p>
      )}

      <div className={s.footer}>
        {editing?.type === "new-space" ? (
          <InlineName
            label={t().sidebar.newSpaceName}
            placeholder={t().sidebar.newSpacePlaceholder}
            onCancel={() => setEditing(null)}
            onSubmit={async (name) => {
              let id: SpaceId;
              try {
                id = await backend.createSpace(name);
              } catch (error) {
                throw new Error(nameError(error, "space"), { cause: error });
              }
              await refresh();
              // A new space is empty: go straight on to its first topic.
              setEditing({ type: "new-deck", spaceId: id, parentId: null });
            }}
          />
        ) : (
          <div className={s.footerActions}>
            <button
              type="button"
              className={s.add}
              onClick={() => setEditing({ type: "new-space" })}
            >
              {t().sidebar.newSpace}
            </button>
            <button
              type="button"
              className={s.add}
              aria-current={route.name === "generate" ? "page" : undefined}
              onClick={() => go({ name: "generate" })}
            >
              {t().sidebar.generate}
            </button>
            <button
              type="button"
              className={s.add}
              aria-current={route.name === "import" ? "page" : undefined}
              onClick={() => go({ name: "import" })}
            >
              {t().sidebar.import}
            </button>
            <button
              type="button"
              className={s.add}
              aria-current={route.name === "settings" ? "page" : undefined}
              onClick={() => go({ name: "settings" })}
            >
              {t().sidebar.settings}
            </button>
          </div>
        )}
        {spaces.some((sp) => sp.decks.length > 0) && (
          <p className={s.legend}>{t().sidebar.legend}</p>
        )}
        <p className={s.legend}>
          <Kbd>{withMod("K")}</Kbd> {t().sidebar.palette}
        </p>
      </div>

      <Dialog
        open={pending?.type === "delete-space"}
        title={
          pending?.type === "delete-space" ? t().sidebar.deleteSpaceTitle(pending.space.name) : ""
        }
        onClose={() => setPending(null)}
        actions={
          <>
            <Button variant="quiet" onClick={() => setPending(null)}>
              {t().common.cancel}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (pending?.type !== "delete-space") return;
                const { space } = pending;
                void act(async () => {
                  await backend.deleteSpace(space.id);
                  if (currentDeck !== undefined && space.decks.some((d) => d.id === currentDeck))
                    go({ name: "today" });
                });
              }}
            >
              {t().sidebar.deleteSpace}
            </Button>
          </>
        }
      >
        {pending?.type === "delete-space" && (
          <p>
            {spaceImpact(pending.space)} {t().common.cannotUndo}
          </p>
        )}
      </Dialog>

      <Dialog
        open={pending?.type === "delete-deck"}
        title={
          pending?.type === "delete-deck" ? t().sidebar.deleteTopicTitle(pending.deck.name) : ""
        }
        onClose={() => setPending(null)}
        actions={
          <>
            <Button variant="quiet" onClick={() => setPending(null)}>
              {t().common.cancel}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (pending?.type !== "delete-deck") return;
                const { space, deck } = pending;
                void act(async () => {
                  await backend.deleteDeck(deck.id);
                  if (
                    currentDeck !== undefined &&
                    subtree(space, deck.id).some((d) => d.id === currentDeck)
                  )
                    go({ name: "today" });
                });
              }}
            >
              {t().sidebar.deleteTopic}
            </Button>
          </>
        }
      >
        {pending?.type === "delete-deck" && (
          <p>
            {deckImpact(pending.space, pending.deck.id)} {t().common.cannotUndo}
          </p>
        )}
      </Dialog>

      <Dialog
        open={pending?.type === "move-deck"}
        title={pending?.type === "move-deck" ? t().sidebar.moveTitle(pending.deck.name) : ""}
        onClose={() => setPending(null)}
        actions={
          <>
            <Button variant="quiet" onClick={() => setPending(null)}>
              {t().common.cancel}
            </Button>
            <Button
              onClick={() => {
                if (pending?.type !== "move-deck") return;
                const { deck } = pending;
                const parentId = moveTo === ROOT ? null : Number(moveTo);
                if (parentId === deck.parentId) return setPending(null);
                void act(() => backend.moveDeck(deck.id, parentId));
              }}
            >
              {t().sidebar.moveAction}
            </Button>
          </>
        }
      >
        {pending?.type === "move-deck" && (
          <RadioList
            label={t().sidebar.where}
            value={moveTo}
            onChange={setMoveTo}
            options={[
              { value: ROOT, label: t().sidebar.topLevel(pending.space.name) },
              ...moveTargets(pending.space, pending.deck.id).map((d) => ({
                value: String(d.id),
                label: d.name,
                depth: d.depth + 1,
              })),
            ]}
          />
        )}
      </Dialog>
    </div>
  );
}

function deckImpact(space: SpaceSummary, id: DeckId): string {
  const { subdecks, exercises } = deletionImpact(space, id);
  if (subdecks === 0 && exercises === 0) return t().sidebar.emptyTopic;
  const parts = [
    subdecks > 0 && subtopicsCount(subdecks),
    exercises > 0 && exercisesCount(exercises),
  ].filter((p): p is string => Boolean(p));
  return t().sidebar.topicImpact(parts, exercises > 0);
}

function spaceImpact(space: SpaceSummary): string {
  const exercises = space.decks.reduce((n, d) => n + d.exercises, 0);
  if (space.decks.length === 0) return t().sidebar.emptySpace;
  return t().sidebar.spaceImpact(space.decks.length, exercises);
}
