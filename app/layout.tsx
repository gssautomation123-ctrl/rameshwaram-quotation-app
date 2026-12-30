import type { Metadata, Viewport } from "next";
import { Anek_Latin } from "next/font/google";
import "./globals.css";

const anek = Anek_Latin({ variable: "--font-anek", subsets: ["latin", "latin-ext"], axes: ["wdth"] });

export const metadata: Metadata = {
  title: "The Rameshwaram Cafe Quotations",
  description: "Event menus and quotations",
};

export const viewport: Viewport = {
  themeColor: "#0e3a2f",
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${anek.variable} font-sans antialiased bg-ground text-ink`}>
        {children}
      </body>
    </html>
  );
}
