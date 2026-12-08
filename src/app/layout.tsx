import type { Metadata, Viewport } from "next";
import { Inter, Inter_Tight, Newsreader } from "next/font/google";
import { Providers } from "@/components/providers";
import { TAPE_DESCRIPTION, TAPE_ORIGIN, TAPE_TITLE } from "@/lib/share-preview";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const interTight = Inter_Tight({ variable: "--font-inter-tight", subsets: ["latin"], weight: ["600", "700"] });
const newsreader = Newsreader({ variable: "--font-newsreader", subsets: ["latin"], weight: ["500", "600"] });

export const metadata: Metadata = {
  metadataBase: new URL(TAPE_ORIGIN),
  title: TAPE_TITLE,
  description: TAPE_DESCRIPTION,
  applicationName: "tape",
  appleWebApp: { capable: true, title: "tape", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0b0c0e" },
    { media: "(prefers-color-scheme: light)", color: "#f6f4ef" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${interTight.variable} ${newsreader.variable} h-full antialiased`}
    >
      <body className="h-dvh overflow-hidden">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
