import { useEffect, useState } from "react";
import { ArrowRight, Snowflake, X } from "lucide-react";
import { useCpl } from "../hooks/useCpl";
import { christmas } from "../lib/christmas";
import { formatCurrency } from "../lib/order";
import { readStoredState, writeStoredState } from "../lib/storage";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";

import "./christmas.css";

const seenKey = christmas.id + "-seen";
const flakes = Array.from({ length: 18 }, (_, i) => ({
  left: ((i * 37 + 3) % 100) + "%",
  width: (i % 3 === 0 ? 12 + i % 5 : 4 + i % 3) + "px",
  opacity: 0.52 + (i % 4) * 0.065,
  animationDuration: (13 + i % 9) + "s",
  animationDelay: -(i * 7.3) + "s",
  "--drift": (i % 2 ? 20 : -26) + "px",
}));

export function ChristmasWelcome({ ordering, onOrder }) {
  const { language, hasSelectedLanguage } = useCpl();
  const id = language === "ID";
  const replay = import.meta.env.DEV && new URLSearchParams(window.location.search).get("preview") === "christmas";
  const [dismissed, setDismissed] = useState(() => {
    if (replay) return false;
    const lastShown = readStoredState(seenKey, Number.isFinite);
    const elapsed = Date.now() - lastShown;
    return lastShown !== null && elapsed >= 0 && elapsed < christmas.popupIntervalDays * 86_400_000;
  });
  const open = hasSelectedLanguage && !ordering && !dismissed;
  useEffect(() => {
    if (open && !replay) writeStoredState(seenKey, Date.now());
  }, [open, replay]);
  return <>
    <div className="holiday-snow" aria-hidden="true">
      {flakes.map((style, i) => (
        <i key={i} style={style} className={i % 3 === 0 ? "snow-crystal" : "snow-dot"}>
          {i % 3 === 0 && <Snowflake strokeWidth={2} />}
        </i>
      ))}
    </div>
    <Dialog open={open} onOpenChange={value => { if (!value) setDismissed(true); }}>
      <DialogContent showClose={false} className="holiday-card">
        <div className="greeting-scroll">
          <svg className="greeting-ornaments" viewBox="0 0 200 152" fill="none" aria-hidden="true">
            <path d="M-8 -7Q83 45 212 13V0Z" fill="#dbe2cf" />
            <path d="M12 -12C62 21 101 22 144 -8" stroke="#834753" strokeWidth="4" />
            <g stroke="#ac905d">
              <path d="M80 0v46m57-46v85" />
              <path d="M77 52v-4a3 3 0 0 1 6 0v4m51 38v-4a3 3 0 0 1 6 0v4" />
            </g>
            <g fill="#b79a63">
              <rect x="73" y="50" width="14" height="7" rx="2" />
              <rect x="131" y="88" width="12" height="6" rx="2" />
              <path d="M35 39q1 7 7 8-6 1-7 8-1-7-7-8 6-1 7-8Z" />
            </g>
            <image href="/CPL_logo.webp" x="49" y="56" width="62" height="62" preserveAspectRatio="xMidYMid meet" />
            <svg x="116" y="93" width="42" height="44" viewBox="0 0 42 44">
              <defs><clipPath id="cpl-bauble-edge"><ellipse cx="21" cy="22" rx="20" ry="21" /></clipPath></defs>
              <ellipse cx="21" cy="22" rx="20" ry="21" fill="#eee4ce" />
              <g clipPath="url(#cpl-bauble-edge)" stroke="#82434b" strokeWidth="6">
                <path d="M-4 3Q17 16 46 -3M-4 17Q18 31 46 10M-4 32Q18 45 46 25M-4 46Q18 57 46 39" />
              </g>
            </svg>
          </svg>
          <DialogClose className="holiday-close" aria-label={id ? "Tutup" : "Close"}>
            <X size={17} aria-hidden="true" />
          </DialogClose>
          <p className="greeting-brand">Clean Plate Lab</p>
          <DialogTitle className="holiday-greeting">Merry <em>Christmas!</em></DialogTitle>
          <div className="greeting-offer">
            <p className="greeting-campaign">{christmas.name}</p>
            <strong>{christmas.percent}% <span>OFF</span></strong>
          </div>
          <DialogDescription className="holiday-note">A little something for your holiday season.</DialogDescription>
          <p className="greeting-terms">
            <span>{id ? "Minimum pembelian" : "Minimum order"} <strong>{formatCurrency(christmas.minimum)}</strong></span>
            <span aria-hidden="true">·</span>
            <span>{id ? "Maksimum diskon" : "Maximum discount"} <strong>{formatCurrency(christmas.cap)}</strong></span>
          </p>
          <Button type="button" className="holiday-action" onClick={() => { setDismissed(true); onOrder(); }}>
            Enjoy the Offer <ArrowRight size={16} aria-hidden="true" />
          </Button>
          <span className="santa-flight-lane greeting-flight" aria-hidden="true" />
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
