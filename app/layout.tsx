import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "Funktion360 Health", description: "Fiktivt sundhedsvæsen – simulationsmiljø" };
export default function RootLayout({children}: Readonly<{children: React.ReactNode}>) {
 return <html lang="da"><body>{children}</body></html>;
}
