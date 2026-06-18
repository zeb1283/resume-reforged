"use client";

import { useEffect } from "react";

// Last-resort boundary for errors thrown in the *root layout itself* (which
// reads the data dir to build the drawer). It replaces the whole document, so
// globals.css and the bundled fonts aren't applied here — styles are inlined
// with the forge palette so it still looks on-brand.
const C = {
  page: "#131214",
  card: "#18161a",
  inset: "#1b191e",
  border: "#28252b",
  heading: "#ece8e2",
  faint: "#8d8893",
  warn: "#c9743c",
  primary: "#ea6a22",
  onPrimary: "#16110c",
};

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "2rem",
          background: C.page,
          color: C.heading,
          fontFamily:
            "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: 460,
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 8,
            padding: 24,
          }}
        >
          <div
            style={{
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
              fontSize: 9.5,
              fontWeight: 500,
              letterSpacing: "0.16em",
              textTransform: "uppercase",
              color: C.warn,
            }}
          >
            ⚠ resume reforged could not start
          </div>
          <h1
            style={{
              margin: "8px 0 0",
              fontSize: 18,
              fontWeight: 600,
              letterSpacing: "-0.01em",
            }}
          >
            Something went wrong loading the app
          </h1>
          <p
            style={{
              margin: "6px 0 0",
              fontSize: 13,
              lineHeight: 1.55,
              color: C.faint,
            }}
          >
            This usually means the data directory couldn&apos;t be read or
            created. Check the terminal for details, then try again.
          </p>
          {error.message ? (
            <pre
              style={{
                margin: "14px 0 0",
                maxHeight: 128,
                overflow: "auto",
                background: C.inset,
                border: `1px solid ${C.border}`,
                borderRadius: 6,
                padding: "10px 12px",
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                fontSize: 11,
                lineHeight: 1.6,
                color: C.faint,
                whiteSpace: "pre-wrap",
              }}
            >
              {error.message}
              {error.digest ? `\n\ndigest: ${error.digest}` : ""}
            </pre>
          ) : null}
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: 16,
              padding: "8px 16px",
              background: C.primary,
              color: C.onPrimary,
              border: "none",
              borderRadius: 6,
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
