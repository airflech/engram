import type { ReactElement } from "react";
import { TopicItem } from "../../design-system/components";
import type { SpaceSummary, TopicSummary } from "../today/model";
import s from "./TopicTree.module.css";

export interface TopicTreeProps {
  spaces: SpaceSummary[];
  currentId?: number;
  onSelect: (topicId: number) => void;
}

export function TopicTree({ spaces, currentId, onSelect }: TopicTreeProps) {
  const renderTopics = (topics: TopicSummary[], depth: number): ReactElement[] =>
    topics.flatMap((t) => [
      <TopicItem
        key={t.id}
        name={t.name}
        due={t.due}
        retention={t.retention}
        depth={depth}
        current={t.id === currentId}
        onSelect={() => onSelect(t.id)}
      />,
      ...(t.children ? renderTopics(t.children, depth + 1) : []),
    ]);

  return (
    <>
      {spaces.map((space) => (
        <section key={space.id} aria-labelledby={`space-${space.id}`}>
          <h2 id={`space-${space.id}`} className={s.space}>
            {space.name}
          </h2>
          <ul className={s.list}>{renderTopics(space.topics, 0)}</ul>
        </section>
      ))}
      {spaces.length > 0 && (
        <p className={s.legend}>Чем бледнее тема, тем больше в ней забылось.</p>
      )}
    </>
  );
}
