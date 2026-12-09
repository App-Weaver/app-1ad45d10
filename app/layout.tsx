import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Header from "@/components/Header";
import OfflineSupport from "@/components/OfflineSupport";
import { getCurrentUser } from "@/lib/auth/session";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Solitaire",
  description: "Classic Klondike solitaire with draw-1 and draw-3 modes.",
};

export const viewport: Viewport = {
  themeColor: "#0b3f29",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const user = await getCurrentUser();
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="felt flex min-h-full flex-col">
        <OfflineSupport owner={user?.id ?? "guest"} />
        <Header />
        {children}
      </body>
    </html>
  );
}
