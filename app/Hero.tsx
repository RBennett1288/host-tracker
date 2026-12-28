import deck from "./pics/home.webp";

/** The photo along the top of a page: the home's own, or the deck. */
export function Hero({ photo, title, sub, tall, children }: { photo?: string; title: string; sub?: React.ReactNode; tall?: boolean; children?: React.ReactNode }) {
  return (
    <div className={`pic${tall ? " tall" : ""}`} style={{ backgroundImage: `url(${photo || deck.src})` }}>
      <div className="pic-t"><div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
        {children}
      </div></div>
    </div>
  );
}
