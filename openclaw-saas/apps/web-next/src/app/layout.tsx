import type { Metadata } from "next";
import "./globals.css";
import Providers from "./providers";

export const metadata: Metadata = {
  title: "Luma Cloud - Cloud Instances Made Simple",
  description: "Your friendly, scalable cloud instances platform. Deploy in seconds with beautiful simplicity.",
  keywords: ["cloud", "instances", "deployment", "SaaS", "hosting", "luma"],
  openGraph: {
    title: "Luma Cloud - Cloud Instances Made Simple",
    description: "Your friendly, scalable cloud instances platform. Deploy in seconds.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  );
}
