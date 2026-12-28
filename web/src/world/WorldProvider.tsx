import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { createWorld, type View, type World } from "./world.ts";

const WorldContext = createContext<World | null>(null);

/** Draws the 3D world behind the page. Children can read it, or null if 3D is not available. */
export function WorldProvider({ children }: { children: ReactNode }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [world, setWorld] = useState<World | null>(null);

  useEffect(() => {
    const created = createWorld(canvasRef.current!);
    setWorld(created);
    return () => created?.dispose();
  }, []);

  return (
    <WorldContext value={world}>
      <canvas ref={canvasRef} aria-hidden="true" className="fixed inset-0 -z-10 h-full w-full" />
      {children}
    </WorldContext>
  );
}

export const useWorld = (): World | null => useContext(WorldContext);

/** Show a view of the world while a page is open. */
export function useView(active: boolean, view: View): void {
  const world = useWorld();
  useEffect(() => {
    if (active) world?.show(view);
  }, [world, active, view]);
}
