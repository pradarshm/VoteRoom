import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { APP_CONFIG } from "@/lib/config";
import "./globals.css";

export const metadata: Metadata = {
  title: `${APP_CONFIG.productName} — Live Public Polling`,
  description:
    "Fast, fair, privacy-conscious live public opinion polls and community contests.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0B1020" },
    { media: "(prefers-color-scheme: light)", color: "#F4F6FB" },
  ],
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const themeCookie = cookieStore.get(APP_CONFIG.themeCookieName)?.value;
  const langCookie = cookieStore.get(APP_CONFIG.langCookieName)?.value;
  const initialTheme = themeCookie === "light" ? "light" : "dark";
  const initialLang = langCookie === "hi" ? "hi" : "en";

  return (
    <html
      lang={initialLang}
      className={initialTheme}
      suppressHydrationWarning
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;500;600;700&family=Noto+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body
        className="min-h-screen bg-canvas font-sans text-ink-primary antialiased"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
