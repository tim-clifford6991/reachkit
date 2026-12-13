"use client";
// False only under the live demo, so a control that would write is not drawn there.
import type React from "react";
import { createContext, useContext } from "react";

const Writable = createContext(true);

export function ReadOnly({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <Writable value={false}>{children}</Writable>;
}

export function useWritable(): boolean {
  return useContext(Writable);
}
