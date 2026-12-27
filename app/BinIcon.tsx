import { BINS, type BinKind } from "@/lib/bins";

export default function BinIcon({ kind }: { kind: BinKind }) {
  const c = BINS[kind].colour;
  return (
    <svg viewBox="0 0 24 30" width="26" height="32" aria-hidden="true" style={{ flex: "none" }}>
      <rect x="2" y="2" width="20" height="5" rx="1.5" fill={c} opacity=".8" />
      <path d="M4 8h16l-1.5 19a2 2 0 0 1-2 1.8H7.5a2 2 0 0 1-2-1.8z" fill={c} />
      <circle cx="8" cy="28.5" r="1.5" fill="#333" />
      <circle cx="16" cy="28.5" r="1.5" fill="#333" />
    </svg>
  );
}
