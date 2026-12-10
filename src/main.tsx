// The web client: one page, its screens chosen by the router (`router.tsx`). No StrictMode: it
// runs effects twice in development, and the player's effect starts a game session.
import "./styles/global.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import { queryClient } from "./lib/data";
import { trackModality } from "./lib/modality";
import { trackTvScale } from "./lib/tvScale";
import { router } from "./router";

// Touch or keys: whether lists show a highlighted row (lib/modality.ts).
trackModality(document.documentElement, window, (query) => matchMedia(query).matches);
// The game grids' and rows' scale, the TV apps' share of the window (lib/tvScale.ts).
trackTvScale(document.documentElement, window);

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
