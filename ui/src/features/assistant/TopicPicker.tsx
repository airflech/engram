import { Checkbox } from "../../design-system/components";
import type { DeckId, SpaceSummary } from "../../lib/bindings";
import { pathOf, subtree } from "../library/tree";
import s from "./Assistant.module.css";

/** Topics to share. A chosen topic brings its subtopics, so those need no choice of their own. */
export function TopicPicker({
  spaces,
  chosen,
  disabled,
  onChange,
}: {
  spaces: SpaceSummary[];
  chosen: DeckId[];
  disabled: boolean;
  onChange: (chosen: DeckId[]) => void;
}) {
  const has = new Set(chosen);
  return (
    <div className={s.topics}>
      {spaces
        .filter((space) => space.decks.length > 0)
        .map((space) => (
          <fieldset key={space.id} className={s.space}>
            <legend>{space.name}</legend>
            {space.decks.map((deck) => {
              const above = pathOf(space, deck.id)
                .slice(0, -1)
                .some((d) => has.has(d.id));
              return (
                <div key={deck.id} style={{ paddingLeft: deck.depth * 20 }}>
                  <Checkbox
                    checked={above || has.has(deck.id)}
                    disabled={disabled || above}
                    onChange={(e) => {
                      const below = new Set(subtree(space, deck.id).map((d) => d.id));
                      const rest = chosen.filter((id) => !below.has(id));
                      onChange(e.target.checked ? [...rest, deck.id] : rest);
                    }}
                  >
                    {deck.name}
                  </Checkbox>
                </div>
              );
            })}
          </fieldset>
        ))}
    </div>
  );
}
