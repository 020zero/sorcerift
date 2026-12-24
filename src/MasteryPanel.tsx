import { useRef, useEffect, useState, useSyncExternalStore } from 'react';
import { masteryBlank, parseMastery, advanceMastery, masteryBadges } from './mastery';
import type { MageId } from './game/characters';
import { CHARACTERS } from './game/characters';
const key = 'sorcerift.mastery',
  listeners = new Set<() => void>();
let saved = (() => {
    try {
      return (
        parseMastery(localStorage.getItem(key)) ??
        parseMastery(localStorage.getItem(key + '.backup')) ??
        masteryBlank()
      );
    } catch {
      return masteryBlank();
    }
  })(),
  saveError = '',
  unsaved = false;
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const notify = () => {
  for (const fn of listeners) fn();
};
function record(mage: MageId, events: Parameters<typeof advanceMastery>[2]) {
  let old: string | null = null;
  try {
    old = localStorage.getItem(key);
    if (old && JSON.parse(old)?.version > 1) {
      saveError = 'Progress from a newer build is kept intact.';
      notify();
      return;
    }
  } catch {
    /* Use current in-memory progress when storage cannot be read. */
  }
  const next = advanceMastery((unsaved ? null : parseMastery(old)) ?? saved, mage, events);
  if (JSON.stringify(next) === JSON.stringify(saved)) return;
  saved = next;
  try {
    if (parseMastery(old)) localStorage.setItem(key + '.backup', old!);
    localStorage.setItem(key, JSON.stringify(saved));
    unsaved = false;
    saveError = '';
  } catch {
    unsaved = true;
    saveError = 'Progress is temporary: browser storage is unavailable.';
  }
  notify();
}
if (typeof window !== 'undefined')
  window.addEventListener('storage', (event) => {
    if (event.key !== key) return;
    const next = parseMastery(event.newValue);
    if (next) {
      saved = next;
      notify();
    }
  });
export function useMasteryEvents(
  mage: MageId,
  events: { air: boolean; hits: number; skillHits: number; casts: number },
) {
  const previous = useRef<{ mage: MageId; hits: number; skillHits: number; casts: number } | null>(
    null,
  );
  useEffect(() => {
    const old = previous.current;
    previous.current = { mage, ...events };
    if (!old || old.mage !== mage) return;
    record(mage, {
      air: events.air,
      hits: Math.max(0, events.hits - old.hits),
      skillHits: Math.max(0, events.skillHits - old.skillHits),
      casts: Math.max(0, events.casts - old.casts),
    });
  }, [mage, events.air, events.hits, events.skillHits, events.casts]);
}
export function useMasteryTitle(mage: MageId) {
  const data = useSyncExternalStore(subscribe, () => saved),
    badges = masteryBadges(mage, data.tracks[mage]);
  return [...badges].reverse().find((b) => b.done)?.name ?? 'APPRENTICE';
}
export function MasteryPanel({ mage }: { mage: MageId }) {
  const [open, setOpen] = useState(false),
    data = useSyncExternalStore(subscribe, () => saved),
    close = useRef<HTMLButtonElement>(null),
    opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    close.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        opener.current?.focus();
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        close.current?.focus();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open]);
  return (
    <>
      <button ref={opener} className="home-version mastery-open" onClick={() => setOpen(true)}>
        MAGE MASTERY
      </button>
      {open && (
        <div className="overlay mastery-overlay">
          <section
            className="mastery-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Mage Mastery"
          >
            <button
              ref={close}
              onClick={() => {
                setOpen(false);
                opener.current?.focus();
              }}
            >
              Close Mastery
            </button>
            <h2>{CHARACTERS[mage].name} Mastery</h2>
            <p>
              Learn at your pace. Badges and titles are cosmetic, saved only in this browser. No
              stat bonuses.
            </p>
            <div>
              {masteryBadges(mage, data.tracks[mage]).map((b) => (
                <article key={b.name}>
                  <span>{b.done ? '✓' : '◇'}</span>
                  <strong>{b.name}</strong>
                  <small>{b.progress}</small>
                </article>
              ))}
            </div>
            <p>
              {saveError ||
                'Practice and Online both count. Clearing browser data clears local mastery. Titles appear on your Home profile only.'}
            </p>
          </section>
        </div>
      )}
    </>
  );
}
