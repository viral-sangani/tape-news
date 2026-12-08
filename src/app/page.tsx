import type { Metadata } from "next";
import { TapeApp } from "@/components/tape/tape-app";
import { getShareStory, SHARE_IMAGE_SIZE, TAPE_DESCRIPTION, TAPE_TITLE } from "@/lib/share-preview";

export async function generateMetadata({ searchParams }: PageProps<"/">): Promise<Metadata> {
  const { story } = await searchParams;
  const card = await getShareStory(typeof story === "string" ? story : undefined);
  const title = card?.title || TAPE_TITLE;
  const description = card?.summary || TAPE_DESCRIPTION;
  const search = card ? `?story=${encodeURIComponent(card.id)}` : "";
  const canonical = `/${search}`;
  const fallback = { url: `/share-image${search}`, alt: card ? `${card.symbol} · ${title}` : title, ...SHARE_IMAGE_SIZE };
  const cover = card?.imageUrl?.startsWith("https://") ? { url: card.imageUrl, alt: title } : null;

  return {
    title: card ? `${title} | ${TAPE_TITLE}` : title,
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: TAPE_TITLE,
      locale: "en_US",
      images: cover ? [cover, fallback] : [fallback],
      ...(card ? { type: "article", publishedTime: new Date(card.publishedAt).toISOString() } : { type: "website" }),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [cover ?? fallback],
    },
  };
}

export default async function Home({ searchParams }: PageProps<"/">) {
  const { story } = await searchParams;
  return <TapeApp initialStory={typeof story === "string" ? story : null} />;
}
