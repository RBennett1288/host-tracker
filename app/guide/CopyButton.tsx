"use client";

import { useState } from "react";

export default function CopyButton({ text, label = "Copy", big }: { text: string; label?: string; big?: boolean }) {
  const [done, setDone] = useState(false);
  return <button type="button" className={big ? "go" : "soft small"} onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 2000); }, () => prompt("Copy this", text))}>{done ? "✓ Copied" : label}</button>;
}
