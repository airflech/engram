import { createContext, use, useMemo, useState, type ReactNode } from "react";
import type { DeckId, ExerciseId } from "../lib/bindings";

/** What a study session reviews, other than today's queue. */
export type StudySource = { type: "deck"; deckId: DeckId } | { type: "mistakes" };

export type Route =
  | { name: "today" }
  | { name: "deck"; deckId: DeckId }
  | { name: "new-exercise"; deckId: DeckId }
  | { name: "edit-exercise"; deckId: DeckId; exerciseId: ExerciseId }
  | { name: "session"; source?: StudySource }
  | { name: "import" }
  | { name: "stats" }
  | { name: "settings" };

export interface Navigation {
  route: Route;
  go: (route: Route) => void;
}

const NavigationContext = createContext<Navigation | null>(null);

export function NavigationProvider({
  initial = { name: "today" },
  children,
}: {
  initial?: Route;
  children: ReactNode;
}) {
  const [route, go] = useState<Route>(initial);
  const value = useMemo(() => ({ route, go }), [route]);
  return <NavigationContext value={value}>{children}</NavigationContext>;
}

// Hooks live next to their provider on purpose; fast refresh reloads this file whole.
// eslint-disable-next-line react-refresh/only-export-components
export function useNavigation(): Navigation {
  const navigation = use(NavigationContext);
  if (!navigation) throw new Error("useNavigation outside NavigationProvider");
  return navigation;
}
