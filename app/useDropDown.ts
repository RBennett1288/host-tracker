"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/** A drop-down that closes when you tap elsewhere, press Escape or move to another page. */
export function useDropDown() {
  const box = useRef<HTMLDetailsElement>(null);
  const path = usePathname();
  const close = () => { if (box.current) box.current.open = false; };
  useEffect(close, [path]);
  useEffect(() => {
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !box.current?.open) return;
      close();
      box.current.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("focusin", away); document.removeEventListener("keydown", key); };
  }, []);
  return { box, close };
}
