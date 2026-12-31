import { ImageResponse } from "next/og";

import { siteConfig } from "@/config/site";

/** Picture shown when a page without its own image is shared. Text only, no historical imagery. */
export async function GET() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 72,
        color: "#fbfaff",
        background: "linear-gradient(120deg, #0c0a14 35%, #5b2bd9 78%, #ff5fae)",
      }}
    >
      <div style={{ fontSize: 40, color: "#b9ff3d" }}>sourced · reviewed · labelled</div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: 124, fontWeight: 700, letterSpacing: -5 }}>historyverse</div>
        <div style={{ fontSize: 44, marginTop: 12 }}>{siteConfig.tagline}</div>
      </div>
    </div>,
    { width: 1200, height: 630 },
  );
}
