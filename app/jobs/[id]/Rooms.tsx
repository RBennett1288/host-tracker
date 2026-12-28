import type { Room } from "@/lib/rooms";

/** The host's notes, and how each room should look. */
export default function Rooms({ notes, rooms, host }: { notes: string; rooms: Room[]; host: string }) {
  return (
    <section>
      {notes && <div className="card"><h2 style={{ marginTop: 0 }}>Notes from {host}</h2><p className="ap-wrap" style={{ margin: 0 }}>{notes}</p></div>}
      {rooms.length > 0 && (
        <>
          <h2 className="rm-h">How each room should look</h2>
          {rooms.map((r) => (
            <div key={r.id} className="card rm">
              <h3>{r.title}</h3>
              {r.photos.length > 0 && (
                <div className={`rm-p${r.photos.length === 1 ? " one" : ""}`}>
                  {r.photos.map((p, i) => {
                    const url = `/photo?p=${encodeURIComponent(p)}`;
                    return <a key={p} href={url} target="_blank" rel="noreferrer"><img src={url} alt={`${r.title}, photo ${i + 1}, open full size`} loading="lazy" /></a>;
                  })}
                </div>
              )}
              {r.body && <ul>{r.body.split("\n").map((x) => x.replace(/^[-•\s]+/, "")).filter(Boolean).map((x, i) => <li key={i}>{x}</li>)}</ul>}
              {r.ask_photo && <p className="muted" style={{ margin: "8px 0 0" }}>📷 Take a photo of this room when you&apos;re done. It goes in your report.</p>}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
