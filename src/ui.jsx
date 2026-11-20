import { useEffect, useRef, useState } from "react";

// Shared UI primitives. Visual styling lives in src/app.css (classes + CSS variables).

const PATHS = {
  check: <path d="M5 12.5l4.2 4.2L19 7" />,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  unlock: <><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 7.6-1.7" /></>,
  swap: <><path d="M7 7h11l-3-3" /><path d="M17 17H6l3 3" /></>,
  chevL: <path d="M15 5l-7 7 7 7" />,
  chevR: <path d="M9 5l7 7-7 7" />,
  heart: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
  plane: <path fill="currentColor" stroke="none" d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" />,
  camera: <><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.4-2h5l1.4 2h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z" /><circle cx="12" cy="12.5" r="3.5" /></>,
  calendar: <><rect x="4" y="5.5" width="16" height="14.5" rx="3" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>,
  x: <path d="M7 7l10 10M17 7L7 17" />,
  undo: <><path d="M8.5 8H4.5V4" /><path d="M4.9 8A7.5 7.5 0 1 1 4.5 12.5" /></>,
  plus: <path d="M12 5.5v13M5.5 12h13" />,
  minus: <path d="M5.5 12h13" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  warn: <><path d="M12 4l9 16H3z" /><path d="M12 10v4" /><path d="M12 17.2v.1" /></>,
  download: <><path d="M12 4v11" /><path d="M7 10l5 5 5-5" /><path d="M5 20h14" /></>,
  share: <><path d="M12 3.5v11" /><path d="M8 7.5l4-4 4 4" /><path d="M7 11H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8" /></>,
};

export function Icon({ name, size = 16, stroke = 2, fill = "none", style, className }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={style}>
      {PATHS[name]}
    </svg>
  );
}

// Animated show/hide. Children mount on first open and stay mounted, so closing animates too.
export function Collapse({ open, children }) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);
  return (
    <div className="collapse" data-open={open} inert={!open || undefined}>
      <div>{mounted && children}</div>
    </div>
  );
}

// Knog-style "TITLE  +/−" accordion inside a card.
export function Accordion({ title, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="card">
      <button className="acc-head tap-soft" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="acc-title">{title}</span>
        <span className="pm" />
      </button>
      <Collapse open={open}>
        <div style={{ padding: "0 18px 20px" }}>{children}</div>
      </Collapse>
    </section>
  );
}

export function Stepper({ value, min = 0, max = 8, onChange, label }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button className="tap hit" disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} aria-label={`Fewer ${label || ""}`}>−</button>
      <span className="v">{value}</span>
      <button className="tap hit" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} aria-label={`More ${label || ""}`}>+</button>
    </div>
  );
}

// True only after the first render, so mount animations skip the initial page load.
export function useAfterFirstRender() {
  const ref = useRef(false);
  useEffect(() => {
    ref.current = true;
  }, []);
  return ref;
}

// Brief "Saved" / "Copied" confirmations.
export function useFlash() {
  const [on, setOn] = useState(false);
  const flash = () => {
    setOn(true);
    setTimeout(() => setOn(false), 1800);
  };
  return [on, flash];
}

export const money = (n) => `${n.toFixed(2).replace(".", ",")} €`;

export function downloadText(filename, text) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  }
}
