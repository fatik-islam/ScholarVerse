import type { Metadata } from "next";
import {
  IBM_Plex_Sans,
  Inter,
  JetBrains_Mono,
  Playfair_Display,
} from "next/font/google";

import { ThemeProvider } from "@/components/providers/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { canonicalAppUrl } from "@/lib/env";

import "./globals.css";

const bodyFont = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const headingFont = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin"],
});

const monoFont = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

const citationFont = IBM_Plex_Sans({
  variable: "--font-plex",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  metadataBase: new URL(canonicalAppUrl),
  title: "ScholarVerse",
  description:
    "Self-hosted academic intelligence for literature, linguistics, and humanities research.",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    description:
      "Self-hosted academic intelligence for literature, linguistics, and humanities research.",
    siteName: "ScholarVerse",
    title: "ScholarVerse",
    type: "website",
    url: canonicalAppUrl,
  },
  icons: {
    icon: "/favicon.png?v=4",
    shortcut: "/favicon.png?v=4",
    apple: "/favicon.png?v=4",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${bodyFont.variable} ${headingFont.variable} ${monoFont.variable} ${citationFont.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem
          disableTransitionOnChange
        >
          <TooltipProvider>
            <div className="flex min-h-screen flex-1 flex-col">
              <div className="flex-1">{children}</div>
              <footer className="border-t border-border/70 bg-background/85 px-4 py-4 text-center text-sm text-muted-foreground backdrop-blur">
                <span>© 2026 ScholarVerse · Built by </span>
                <a
                  href="https://www.linkedin.com/in/faatik"
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-foreground underline decoration-border underline-offset-4 transition-colors hover:text-primary"
                >
                  Syed Fatik Islam
                </a>
              </footer>
            </div>
            <Toaster richColors position="top-right" />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
