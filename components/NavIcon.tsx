/** The phone menu's icons: one weight, one box, drawn in the label's own colour. */

const PATHS = {
  explore: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM15.6 8.4l-2 5.2-5.2 2 2-5.2 5.2-2Z",
  market: "M4.5 9.5V20h15V9.5M3 9.5 5 4h14l2 5.5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0ZM9.5 20v-5.5h5V20",
  mint: "M11 4l1.9 5.1L18 11l-5.1 1.9L11 18l-1.9-5.1L4 11l5.1-1.9L11 4ZM18.5 15.5v5M16 18h5",
  collections: "M4 4h6.5v6.5H4V4ZM13.5 4H20v6.5h-6.5V4ZM4 13.5h6.5V20H4v-6.5ZM13.5 13.5H20V20h-6.5v-6.5Z",
  portfolio: "M4 7.5V18a2 2 0 0 0 2 2h14V9H5.5A1.5 1.5 0 0 1 4 7.500 2.500 2.500 0 0 1 6.500 5H17.500v4M16.200 14.500h.1",
  trenches: "M12 3l7.500 3v5.500c0 4.600-3.100 8-7.500 9.500-4.400-1.500-7.500-4.900-7.500-9.500V6L12 3Z",
  kols: "M9 11.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM2.500 20a6.500 6.500 0 0 1 13 0M16 4.900a3.500 3.500 0 0 1 0 6.200M18.300 14.600A6.500 6.500 0 0 1 21.500 20",
  create: "M4 4h16v16H4V4ZM12 8.500v7M8.500 12h7",
  manage: "M4 7.500h8.500M17.500 7.500H20M4 16.500h2.500M11.500 16.500H20M15 10a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5ZM9 19a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z",
} as const;

export type NavIconName = keyof typeof PATHS;

export function NavIcon({ name }: { name: NavIconName }) {
  return (
    <svg className="drawer-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
