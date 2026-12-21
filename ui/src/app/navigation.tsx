import {
  createContext,
  use,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import type { DeckId, ExerciseId } from "../lib/bindings";

/** What a study session reviews, other than today's queue. */
export type StudySource =
  | { type: "deck"; deckId: DeckId }
  | { type: "mistakes" }
  /** One more portion after today's. */
  | { type: "more" };

export type Route =
  | { name: "today" }
  | { name: "deck"; deckId: DeckId }
  | { name: "new-exercise"; deckId: DeckId }
  | { name: "edit-exercise"; deckId: DeckId; exerciseId: ExerciseId }
  | { name: "session"; source?: StudySource }
  | { name: "import" }
  | { name: "generate" }
  | { name: "stats" }
  | { name: "waiting" }
  | { name: "settings" };

export interface Navigation {
  route: Route;
  /**
   * Open a page. If the current one has unsaved input, it asks first;
   * `discard` leaves at once, e.g. after saving.
   */
  go: (route: Route, options?: { discard?: boolean }) => void;
}

interface Guard {
  /** The current page has something to lose. */
  unsavedRef: RefObject<boolean>;
  /** Where the learner wanted to go when the page stopped them. */
  pending: Route | null;
  stay: () => void;
}

const NavigationContext = createContext<Navigation | null>(null);
const GuardContext = createContext<Guard | null>(null);

export function NavigationProvider({
  initial = { name: "today" },
  children,
}: {
  initial?: Route;
  children: ReactNode;
}) {
  const [route, setRoute] = useState<Route>(initial);
  const [pending, setPending] = useState<Route | null>(null);
  const unsavedRef = useRef(false);
  const go = useCallback((to: Route, { discard = false } = {}) => {
    if (unsavedRef.current && !discard) return setPending(to);
    setPending(null);
    setRoute(to);
  }, []);
  const stay = useCallback(() => setPending(null), []);
  const value = useMemo(() => ({ route, go }), [route, go]);
  const guard = useMemo(() => ({ unsavedRef, pending, stay }), [pending, stay]);
  return (
    <NavigationContext value={value}>
      <GuardContext value={guard}>{children}</GuardContext>
    </NavigationContext>
  );
}

// Hooks live next to their provider on purpose; fast refresh reloads this file whole.
// eslint-disable-next-line react-refresh/only-export-components
export function useNavigation(): Navigation {
  const navigation = use(NavigationContext);
  if (!navigation) throw new Error("useNavigation outside NavigationProvider");
  return navigation;
}

/** Keep the learner on this page while `unsaved`; `asking` is when to show the question. */
// eslint-disable-next-line react-refresh/only-export-components
export function useUnsavedGuard(unsaved: boolean) {
  const guard = use(GuardContext);
  const { go } = useNavigation();
  if (!guard) throw new Error("useUnsavedGuard outside NavigationProvider");
  const { unsavedRef, pending, stay } = guard;
  useLayoutEffect(() => {
    unsavedRef.current = unsaved;
    return () => {
      unsavedRef.current = false;
    };
  }, [unsavedRef, unsaved]);
  return {
    asking: pending !== null,
    stay,
    leave: () => pending && go(pending, { discard: true }),
  };
}
