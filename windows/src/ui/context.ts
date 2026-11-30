import { createContext, useContext, useSyncExternalStore } from "react";
import type { Snapshot, Store } from "../store/store";

export const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useStore outside StoreContext");
  return store;
}

/** The current snapshot; re-renders whenever data, today or the selection changes. */
export function useSnapshot(): Snapshot {
  const store = useStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
