import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "OpenClaw - Cloud Instances Made Simple",
  description: "Your friendly, scalable cloud instances SaaS platform for seamless growth and deployments. Deploy in seconds with our hamster-powered infrastructure.",
  keywords: ["cloud", "instances", "deployment", "SaaS", "hosting"],
  openGraph: {
    title: "OpenClaw - Cloud Instances Made Simple",
    description: "Your friendly, scalable cloud instances SaaS platform for seamless growth and deployments.",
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
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

