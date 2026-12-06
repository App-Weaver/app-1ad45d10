import { RANK_LABEL, SUIT_SYMBOL, isRed, type Card } from "@/lib/solitaire";

export function CardFace({ card }: { card: Card }) {
  const red = isRed(card.suit);
  const label = `${RANK_LABEL[card.rank]}${SUIT_SYMBOL[card.suit]}`;
  return (
    <div
      className={`card relative flex flex-col border border-slate-300 bg-white shadow-md ${red ? "text-red-600" : "text-slate-900"}`}
      aria-label={label}
    >
      <div
        className="absolute left-[6%] top-[2%] flex items-baseline gap-[2%] font-bold leading-none tracking-tight"
        style={{ fontSize: "calc(var(--cw) * 0.36)" }}
      >
        <span>{RANK_LABEL[card.rank]}</span>
        <span style={{ fontSize: "calc(var(--cw) * 0.24)" }}>{SUIT_SYMBOL[card.suit]}</span>
      </div>
      <div
        className="absolute bottom-[2%] right-[6%] rotate-180 font-bold leading-none tracking-tight"
        style={{ fontSize: "calc(var(--cw) * 0.36)" }}
      >
        {RANK_LABEL[card.rank]}
      </div>
      <div className="m-auto leading-none" style={{ fontSize: "calc(var(--cw) * 0.3)" }}>
        {SUIT_SYMBOL[card.suit]}
      </div>
    </div>
  );
}

export function CardBack() {
  return <div className="card card-back shadow-md" aria-label="Face-down card" />;
}

export function formatTime(total: number): string {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}
