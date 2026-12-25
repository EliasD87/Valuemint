import { timeAgo, timeAgoShort } from "@/lib/format";

type Translator = (text: string, vars?: Record<string, string | number>) => string;

/** `timeAgoShort` in the visitor's language: "23h", "23時間". */
export function agoShort(t: Translator, timestamp: number): string {
  const text = timeAgoShort(timestamp);
  const m = /^(\d+)(mo|m|h|d|y)$/.exec(text);
  return m === null ? t(text) : t(`{count}${m[2]}`, { count: m[1]! });
}

/** `timeAgo` in the visitor's language: "3 minutes ago", "3分前". */
export function agoLong(t: Translator, timestamp: number): string {
  const text = timeAgo(timestamp);
  const m = /^(\d+) (\w+) ago$/.exec(text);
  return m === null ? t(text) : t(`{count} ${m[2]} ago`, { count: m[1]! });
}
