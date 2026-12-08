import { PREVIEW_ALT, renderPreviewCard } from "@/components/og/preview-card";

export const alt = PREVIEW_ALT;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return renderPreviewCard();
}
