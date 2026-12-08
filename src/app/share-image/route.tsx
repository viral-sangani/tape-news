import { ImageResponse } from "next/og";
import { getShareStory, SHARE_IMAGE_SIZE, TAPE_DESCRIPTION } from "@/lib/share-preview";

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("story") ?? undefined;
  const story = await getShareStory(id);

  return new ImageResponse(
    <div style={{
      width: "100%", height: "100%", display: "flex", flexDirection: "column",
      justifyContent: "space-between", padding: "60px 72px",
      backgroundColor: "#0b0c0e", color: "#f6f4ef", borderTop: "8px solid #47be93",
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 32 }}>
        <span style={{ fontSize: 52, fontWeight: 700, letterSpacing: "-3px" }}>tape</span>
        {story && <span style={{ fontSize: 28, fontWeight: 700, color: "#65d3aa" }}>{story.symbol}</span>}
      </div>
      <div style={{ display: "flex", fontSize: 60, lineHeight: 1.12, fontWeight: 700, letterSpacing: "-2px" }}>
        <span style={{ lineClamp: 4 }}>{story?.title || TAPE_DESCRIPTION}</span>
      </div>
      <div style={{ display: "flex", fontSize: 25, color: "#a9acb3" }}>news.thefriday.xyz</div>
    </div>,
    {
      ...SHARE_IMAGE_SIZE,
      headers: { "Cache-Control": id && !story ? "no-store" : "public, max-age=300, s-maxage=3600" },
    },
  );
}
