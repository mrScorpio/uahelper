import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ТурбИНГКа",
  description: "Live tag value display",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ru"><body>{children}</body></html>;
}
