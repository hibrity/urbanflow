import { create } from "zustand";

export type Route = "dashboard" | "traffic" | "parking" | "fleet" | "nav";

export function routeFromHash(): Route {
  const h = window.location.hash.replace(/^#\/?/, "");
  if (h === "traffic" || h === "parking" || h === "fleet" || h === "nav") return h;
  return "dashboard";
}

interface UiState {
  route: Route;
  toast: string | null;
  setRoute: (r: Route) => void;
  setToast: (msg: string | null) => void;
}

export const useUi = create<UiState>((set) => ({
  route: routeFromHash(),
  toast: null,
  setRoute: (r) => {
    window.location.hash = `/${r}`;
    set({ route: r });
  },
  setToast: (msg) => set({ toast: msg }),
}));
