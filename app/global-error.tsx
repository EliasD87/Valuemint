"use client";

/**
 * The last resort: an error thrown by the root layout itself.
 *
 * When this renders, the root layout did not, so there is no header, no fonts,
 * no theme attribute and no stylesheet — this component replaces `<html>` and
 * `<body>` outright. That is why every style here is inline and every colour is
 * a literal: importing the stylesheet would mean trusting the same module graph
 * that just failed.
 *
 * Deliberately plain. Its only jobs are to not be a white screen, to say
 * something true, and to offer a reload.
 *
 * Its few words are here in every language for the same reason: the
 * dictionaries are part of what may have failed to load.
 */
const WORDS = {
  en: ["The site failed to start.", "This is a fault on our side, not with your wallet. Nothing was signed and nothing was changed on chain.", "Reload", "Reference"],
  zh: ["网站未能启动。", "这是我们这边的问题，与你的钱包无关。没有签署任何内容，链上也没有任何更改。", "重新加载", "参考编号"],
  ja: ["サイトを起動できませんでした。", "これは当サイト側の問題で、ウォレットの問題ではありません。署名は行われておらず、チェーン上の変更もありません。", "再読み込み", "参照番号"],
  pt: ["O site não conseguiu iniciar.", "A falha é nossa, não da sua carteira. Nada foi assinado e nada mudou na blockchain.", "Recarregar", "Referência"],
} as const;

function words(): readonly [string, string, string, string] {
  try {
    const saved = window.localStorage.getItem("valuemint:locale");
    if (saved !== null && saved in WORDS) return WORDS[saved as keyof typeof WORDS];
  } catch {
    /* Storage can be off. */
  }
  return WORDS.en;
}

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [title, text, reload, reference] = words();
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: "2rem 1.25rem",
          background: "#0d0f13",
          color: "#eef1f6",
          fontFamily:
            "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
          lineHeight: 1.6,
        }}
      >
        <main style={{ maxWidth: "34rem", textAlign: "center" }}>
          <p
            style={{
              margin: "0 0 0.9rem",
              fontSize: "0.72rem",
              fontWeight: 700,
              letterSpacing: "0.18em",
              textTransform: "uppercase",
              color: "#737e90",
            }}
          >
            ValueMint
          </p>
          <h1
            style={{
              margin: 0,
              fontSize: "clamp(1.6rem, 5vw, 2.3rem)",
              letterSpacing: "-0.03em",
              lineHeight: 1.15,
            }}
          >
            {title}
          </h1>
          <p style={{ margin: "1rem 0 0", color: "#a3adbd" }}>
            {text}
          </p>

          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: "1.75rem",
              minHeight: "44px",
              padding: "0.7rem 1.6rem",
              borderRadius: "999px",
              border: "1px solid #eef1f6",
              background: "#eef1f6",
              color: "#0d0f13",
              font: "inherit",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {reload}
          </button>

          {error.digest === undefined ? null : (
            <p style={{ marginTop: "1.5rem", fontSize: "0.82rem", color: "#737e90" }}>
              {reference} {error.digest}
            </p>
          )}
        </main>
      </body>
    </html>
  );
}
