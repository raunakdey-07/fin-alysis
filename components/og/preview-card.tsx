import { ImageResponse } from "next/og";

/**
 * The link-preview card for the site, shown when the URL is shared on LinkedIn,
 * X, Slack, WhatsApp or a submission form. Without it a shared link previewed
 * as text only.
 *
 * Drawn with next/og at build time. Colours are the site's own (stone-50 page,
 * teal-700 accent); the font is next/og's default, because the site's IBM Plex
 * files are WOFF2, which next/og cannot read.
 */
export const PREVIEW_SIZE = { width: 1200, height: 630 };
export const PREVIEW_ALT =
  "Fin-alysis: read an NSE company from published numbers. Sector-relative scores, timestamped prices and news tone, with every source linked.";

const siteHost = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://fin-alysis.vercel.app").host;

const POINTS = [
  "Scores from P/E, P/B, ROE and ROCE against the company's own sector",
  "Prices carry the exchange's timestamp, and a close is never called live",
  "News tone from recent headlines, with every source linked",
];

export function renderPreviewCard(): ImageResponse {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: "#fafaf9",
          color: "#1c1917",
        }}
      >
        <div style={{ width: 24, height: "100%", background: "#0f766e", display: "flex" }} />
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: "64px 72px",
            flex: 1,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 28, letterSpacing: 6, color: "#0f766e", fontWeight: 700 }}>
              FIN-ALYSIS
            </div>
            <div style={{ fontSize: 64, fontWeight: 700, lineHeight: 1.1, marginTop: 24, maxWidth: 960 }}>
              Read an NSE company from published numbers.
            </div>
            <div style={{ display: "flex", flexDirection: "column", marginTop: 40 }}>
              {POINTS.map((point) => (
                <div key={point} style={{ display: "flex", alignItems: "center", marginTop: 14 }}>
                  <div
                    style={{ width: 12, height: 12, borderRadius: 6, background: "#0f766e", marginRight: 20 }}
                  />
                  <div style={{ fontSize: 28, color: "#44403c" }}>{point}</div>
                </div>
              ))}
            </div>
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 24,
              color: "#57534e",
              borderTop: "2px solid #e7e5e4",
              paddingTop: 24,
            }}
          >
            <div>{`2,600+ NSE companies · ${siteHost}`}</div>
            <div>Educational research, not advice</div>
          </div>
        </div>
      </div>
    ),
    PREVIEW_SIZE
  );
}
