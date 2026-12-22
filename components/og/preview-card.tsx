import { ImageResponse } from "next/og";

/**
 * The link-preview card for the site, shown when the URL is shared on LinkedIn,
 * X, Slack, WhatsApp or a submission form. Without it a shared link previewed
 * as text only.
 *
 * Drawn with next/og at build time: the teal field from the top of the page, one
 * sentence, and a length of rule with its hairline set. The font is next/og's
 * default, because the site's IBM Plex files are WOFF2, which next/og cannot read.
 */
export const PREVIEW_SIZE = { width: 1200, height: 630 };
export const PREVIEW_ALT =
  "Fin-alysis: read an NSE company from published numbers. A length of ruler with its marker set, on deep teal. Open source.";

const siteHost = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://fin-alysis.vercel.app").host;

const FIELD = "#0f3d3a";
const INK = "#f4faf7";
const QUIET = "#b3d0c9";

/** Ticks every 20px, as on the page's own ruler: long, half and short. */
const TICKS = Array.from({ length: 61 }, (_, index) => ({
  left: index * 20,
  height: index % 10 === 0 ? 72 : index % 5 === 0 ? 48 : 30,
  major: index % 10 === 0,
}));

export function renderPreviewCard(): ImageResponse {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: FIELD,
          color: INK,
          padding: "60px 72px 56px",
          position: "relative",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 30 }}>
          <div style={{ fontWeight: 700 }}>Fin-alysis</div>
          <div style={{ color: QUIET }}>Open source</div>
        </div>

        <div style={{ display: "flex", fontSize: 76, fontWeight: 700, lineHeight: 1.05, maxWidth: 960, marginTop: -130 }}>
          Read an NSE company from published numbers
        </div>

        {TICKS.map((tick) => (
          <div
            key={tick.left}
            style={{
              position: "absolute",
              top: 392,
              left: tick.left,
              width: tick.major ? 3 : 2,
              height: tick.height,
              background: QUIET,
            }}
          />
        ))}
        <div
          style={{ position: "absolute", top: 368, left: 756, width: 8, height: 120, borderRadius: 4, background: INK }}
        />

        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 26, color: QUIET }}>
          <div>{`2,600+ companies, each on its own sector's scale`}</div>
          <div>{siteHost}</div>
        </div>
      </div>
    ),
    PREVIEW_SIZE
  );
}
