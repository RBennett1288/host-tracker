/** The drawing used wherever a host hasn't added a photo. */
export default function Coast() {
  return (
    <svg viewBox="0 0 900 420" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x2="0" y2="1"><stop stopColor="#5fb3c4" /><stop offset="1" stopColor="#fbe3c4" /></linearGradient>
        <linearGradient id="sea" x2="0" y2="1"><stop stopColor="#2f93a3" /><stop offset="1" stopColor="#0d6470" /></linearGradient>
      </defs>
      <path fill="url(#sky)" d="M0 0h900v250H0z" /><circle cx="300" cy="150" r="38" fill="#fff3d6" />
      <path fill="#8dbcc0" d="M0 214q120-52 260-18t300-16 340 8v50H0z" /><path fill="url(#sea)" d="M0 226h900v110H0z" />
      <path stroke="#e9f7f5" strokeWidth="3" strokeLinecap="round" opacity=".7" d="M400 256h60M430 284h50" />
      <path fill="#f2dcb0" d="M0 336q200-46 420-22t480-34v140H0z" /><path fill="#7d9a6a" d="M380 420q40-104 230-112t290-46v158z" />
      <path fill="#0b3440" opacity=".25" d="M500 336h300l40 18H470z" /><path fill="#fffaf0" d="M520 196h260v144H520z" /><path fill="#e3d6c0" d="M690 196h90v144h-90z" />
      <path fill="#12343b" d="M496 202 604 118h134l66 84z" /><path fill="#1f4c55" d="M604 118h134l66 84H690z" />
      <path fill="#ffd58a" d="M542 224h58v54h-58zM620 224h50v54h-50z" /><path stroke="#12343b" strokeWidth="4" d="M571 224v54M645 224v54" />
      <path fill="#d6452e" d="M716 250h36v90h-36z" /><path fill="#a9825a" d="M478 330h226v12H478z" />
      <path stroke="#a9825a" strokeWidth="5" d="M486 330v-30M530 330v-30M574 330v-30M618 330v-30M662 330v-30M482 300h184M500 342v24M680 342v20" />
      <path fill="none" stroke="#6b5a48" strokeWidth="12" strokeLinecap="round" d="M842 372q-6-110 10-200M846 260q-26-28-40-56" />
      <g fill="#4f7a5c"><ellipse cx="852" cy="140" rx="66" ry="40" /><ellipse cx="800" cy="188" rx="40" ry="24" /></g><ellipse cx="868" cy="126" rx="40" ry="22" fill="#6f9a72" />
    </svg>
  );
}

export function Hero({ photo, title, sub, tall, children }: { photo?: string; title: string; sub?: React.ReactNode; tall?: boolean; children?: React.ReactNode }) {
  return (
    <div className={`pic${tall ? " tall" : ""}`} style={photo ? { backgroundImage: `url(${photo})` } : undefined}>
      {!photo && <Coast />}
      <div className="pic-t"><div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
        {children}
      </div></div>
    </div>
  );
}
