"use client";

import { createContext, useContext } from "react";

/** Lets the daily-session runner pause any practice timer inside it. */
export const PracticePauseContext = createContext(false);

export function usePracticePaused() {
  return useContext(PracticePauseContext);
}
