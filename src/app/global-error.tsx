"use client";

/** Replaces the whole page when even the layout failed, so it brings its own plain styles. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#0c0a14",
          color: "#fbfaff",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <title>This page did not load · HISTORYVERSE</title>
        <main style={{ maxWidth: 480, padding: 24 }}>
          <h1 style={{ fontSize: 36 }}>This page did not load</h1>
          <p>Something went wrong on our side. Trying again often helps.</p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              border: 0,
              borderRadius: 999,
              padding: "12px 24px",
              fontSize: 16,
              fontWeight: 700,
              background: "#b9ff3d",
              color: "#0c0a14",
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
