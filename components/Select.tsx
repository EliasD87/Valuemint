"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Art } from "@/components/Art";
import { useT } from "@/lib/i18n";
import "./Select.css";

/**
 * A dropdown that looks like the rest of the site.
 *
 * A native `<select>` is styled only down to its closed box: the list it opens
 * is drawn by the operating system, in the system font, with the system's blue
 * highlight, and no stylesheet reaches it. On a dark page that is a white panel
 * with a Windows-blue row in it, which is exactly what was reported — three
 * screenshots of the same fault on three different pages.
 *
 * So the list is ours. The cost of that is everything a native select gives
 * away for free, and it is all here rather than skipped:
 *
 *   - keyboard: Enter, Space, Arrow keys and Alt+Down open it; arrows move;
 *     Home and End jump; Enter and Space choose; Escape and Tab close without
 *     choosing, which is what a native one does;
 *   - type-ahead: typing jumps to the next option starting with those letters,
 *     with a short buffer so "su" reaches "Super rare" rather than stopping at
 *     the first S;
 *   - screen readers: a real `listbox` with `aria-activedescendant`, so the
 *     focused option is announced while focus itself stays on the button;
 *   - a click anywhere else closes it, and so does scrolling the page under it.
 *
 * What it deliberately does NOT do is portal itself to the body. Everything it
 * opens inside is a short row of filters, the menu is positioned against its
 * own trigger, and a portal would bring the containing-block problem this
 * project has already paid for once — `backdrop-filter` and `transform` both
 * make `position: fixed` resolve against an ancestor instead of the viewport.
 * If a caller ever puts one inside `overflow: hidden`, that is the moment to
 * revisit this, not before.
 *
 * That moment came (2026-11-10): the offer dialog scrolls, its Expires select
 * sits at the bottom, and the menu ran past the dialog's edge and was cut off.
 * Still no portal. The menu measures the room above and below its trigger
 * inside the nearest box that clips it, opens upward when the room is above,
 * as a native select does, and shrinks to whatever room there is.
 */

export interface SelectOption {
  value: string;
  label: string;
  /** Shown dimmed after the label — a count, a hint. Never part of matching. */
  note?: string;
  /**
   * A small picture before the label, for a list of pieces rather than words.
   * An empty string keeps the space for one that is not known yet.
   */
  image?: string;
}

function OptionArt({ image }: { image: string | undefined }) {
  if (image === undefined) return null;
  return (
    <span className="sel-art" aria-hidden="true">
      {image === "" ? null : <Art src={image} alt="" sizes="44px" />}
    </span>
  );
}

export function Select({
  value,
  onChange,
  options,
  label,
  id,
  className,
  placeholder,
  search,
  searchIn,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  /** Describes the control when there is no visible `<label>` beside it. */
  label?: string;
  id?: string;
  className?: string;
  /** The closed box's words while `value` is none of the options. The first option's, without it. */
  placeholder?: string;
  /** Puts a search box above the list, with these words in it. For lists that grow. */
  search?: string;
  /** What a search looks through, where that is more than the list shows. */
  searchIn?: SelectOption[];
}) {
  const t = useT();
  const auto = useId();
  const listId = `${id ?? auto}-list`;

  const [open, setOpen] = useState(false);
  /** Which option the keyboard is on. Not the same as the chosen one. */
  const [active, setActive] = useState(0);
  const [query, setQuery] = useState("");
  const wanted = query.trim().toLowerCase();
  /** The rows on screen: every option, or those the search matches. */
  const rows = wanted === "" ? options : (searchIn ?? options).filter((o) => o.label.toLowerCase().includes(wanted));

  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const typed = useRef<{ text: string; at: number }>({ text: "", at: 0 });

  const chosen = options.findIndex((o) => o.value === value);
  const current = chosen === -1 && placeholder !== undefined ? { value: "", label: placeholder } : options[chosen === -1 ? 0 : chosen];

  /** Opening lands on the chosen option, not the top of the list. */
  const openMenu = () => {
    setActive(chosen === -1 ? 0 : chosen);
    setQuery("");
    setOpen(true);
  };

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };

  const pick = (i: number) => {
    const option = rows[i];
    if (option === undefined) return;
    onChange(option.value);
    close();
  };

  /**
   * Outside clicks and page scrolls close it.
   *
   * `pointerdown` rather than `click`, so the menu is gone before whatever was
   * clicked underneath reacts. Scroll is captured, because the thing that moved
   * may be a container rather than the window — the menu is positioned against
   * its trigger and would otherwise be left behind.
   */
  useEffect(() => {
    if (!open) return;

    const away = (e: PointerEvent) => {
      if (root.current !== null && !root.current.contains(e.target as Node)) setOpen(false);
    };

    /**
     * A scroll somewhere ELSE closes the menu. A scroll inside it does not.
     *
     * The menu is positioned against its trigger, so it has to go when the page
     * moves under it — but this listener is on `window` in the capture phase,
     * which is the only way to hear a scroll from a container that is not the
     * window, and that means it also hears the menu scrolling itself. A list
     * long enough to need a scrollbar therefore closed the instant it was
     * dragged, which is the one thing a scrollbar must not do.
     */
    const moved = (e: Event) => {
      /* A phone's keyboard resizes and scrolls the page on its way in. */
      if (field.current !== null && document.activeElement === field.current) return;
      const target = e.target;
      if (
        root.current !== null &&
        target instanceof Node &&
        root.current.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    document.addEventListener("pointerdown", away);
    window.addEventListener("scroll", moved, { passive: true, capture: true });
    window.addEventListener("resize", moved, { passive: true });

    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("scroll", moved, { capture: true });
      window.removeEventListener("resize", moved);
    };
  }, [open]);

  /**
   * Which way the menu opens, and how tall it may be.
   *
   * Measured in a layout effect, so it is settled before the menu's first
   * paint and never seen opening the wrong way. The box it must stay inside is
   * the nearest ancestor that clips (any overflow but `visible`), or the
   * window: a dialog's scrolling body, in the case that prompted this.
   */
  const [above, setAbove] = useState(false);
  const [room, setRoom] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const menu = panel.current ?? list.current;
    if (!open || button.current === null || menu === null) return;
    const trigger = button.current.getBoundingClientRect();
    let top = 0;
    let bottom = window.innerHeight;
    for (let el = root.current?.parentElement ?? null; el !== null; el = el.parentElement) {
      if (getComputedStyle(el).overflowY === "visible") continue;
      const box = el.getBoundingClientRect();
      top = Math.max(top, box.top);
      bottom = Math.min(bottom, box.bottom);
      break;
    }
    /* The 6px gap the stylesheet leaves, plus a little air at the edge. */
    const spare = 6 + 8;
    const below = bottom - trigger.bottom - spare;
    const over = trigger.top - top - spare;
    const up = menu.scrollHeight > below && over > below;
    setAbove(up);
    setRoom(Math.max(120, Math.floor(up ? over : below)));
  }, [open]);

  /** Ready to type into, except on a touch screen, where that would raise the keyboard over the list. */
  useEffect(() => {
    if (open && window.matchMedia("(pointer: fine)").matches) field.current?.focus({ preventScroll: true });
  }, [open]);

  /** Keep the keyboard's option in view in a list long enough to scroll. */
  useEffect(() => {
    if (!open) return;
    list.current
      ?.querySelector<HTMLElement>(`[data-i="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  /** Jump to the next option whose label starts with what was typed. */
  const typeAhead = (key: string) => {
    const now = Date.now();
    const text = (now - typed.current.at < 600 ? typed.current.text : "") + key.toLowerCase();
    typed.current = { text, at: now };

    const from = open ? active : chosen === -1 ? 0 : chosen;
    for (let n = 1; n <= options.length; n++) {
      const i = (from + n) % options.length;
      if (options[i]!.label.toLowerCase().startsWith(text)) {
        if (open) setActive(i);
        else onChange(options[i]!.value);
        return;
      }
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        openMenu();
        return;
      }
      if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        typeAhead(e.key);
      }
      return;
    }

    switch (e.key) {
      case "Escape":
        e.preventDefault();
        close();
        break;
      case "Tab":
        /** Closes WITHOUT choosing, and lets focus move on, as a native one does. */
        setOpen(false);
        break;
      case "ArrowDown":
        e.preventDefault();
        setActive((i) => Math.min(i + 1, rows.length - 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((i) => Math.max(i - 1, 0));
        break;
      /* In the search box the rest are for typing: letters, the space, Home and End. */
      case " ":
        if (e.target === field.current) break;
        e.preventDefault();
        pick(active);
        break;
      case "Home":
        if (e.target === field.current) break;
        e.preventDefault();
        setActive(0);
        break;
      case "End":
        if (e.target === field.current) break;
        e.preventDefault();
        setActive(options.length - 1);
        break;
      case "Enter":
        e.preventDefault();
        pick(active);
        break;
      default:
        if (e.target === field.current) break;
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          typeAhead(e.key);
        }
    }
  };

  const size = room === undefined ? undefined : ({ ["--sel-room" as string]: `${room}px` } as CSSProperties);

  const menu = (menuClass: string, style?: CSSProperties) => (
    <ul ref={list} id={listId} className={menuClass} style={style} role="listbox" aria-label={label} tabIndex={-1}>
      {rows.map((o, i) => (
        <li
          key={o.value}
          id={`${listId}-${i}`}
          data-i={i}
          role="option"
          aria-selected={o.value === value}
          className={`sel-option${i === active ? " is-active" : ""}${o.value === value ? " is-chosen" : ""}`}
          /* Keeps the focus where it is. Choosing waits for the click: a finger
             put down to scroll the list used to pick whatever it landed on. */
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => pick(i)}
          onPointerEnter={() => setActive(i)}
        >
          <OptionArt image={o.image} />
          <span className="sel-option-label">{o.label}</span>
          {o.note === undefined ? null : <span className="sel-option-note">{o.note}</span>}
          <svg className="sel-tick" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
            <path
              d="M2.5 6.4 4.9 8.8 9.5 3.6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </li>
      ))}
    </ul>
  );

  return (
    <div ref={root} className={`sel${className === undefined ? "" : ` ${className}`}`}>
      <button
        ref={button}
        type="button"
        id={id}
        className="sel-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={label}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={onKeyDown}
      >
        <OptionArt image={current?.image} />
        <span className="sel-value">{current?.label ?? ""}</span>
        {/* Marked hidden: the button already says what is chosen, and a second
            reading of the same thing is noise. */}
        <svg className="sel-caret" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
          <path
            d="M2.5 4.5 6 8l3.5-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {!open ? null : search === undefined ? (
        menu(`sel-menu${above ? " is-above" : ""}`, size)
      ) : (
        <div ref={panel} className={`sel-menu sel-panel${above ? " is-above" : ""}`} style={size}>
          <div className="sel-search">
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM10.8 10.8 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <input
              ref={field}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={rows.length === 0 ? undefined : `${listId}-${active}`}
              aria-label={search}
              placeholder={search}
              autoComplete="off"
              spellCheck={false}
              maxLength={60}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
            />
          </div>
          {rows.length === 0 ? (
            <p className="sel-none" role="status">
              {t("Nothing by that name")}
            </p>
          ) : (
            menu("sel-list")
          )}
        </div>
      )}
    </div>
  );
}
