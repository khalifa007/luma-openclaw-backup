import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Sign In - Luma AI Chat',
  description: 'Sign in to Luma with your Google account. Get your own dedicated AI assistant with a personal containerized environment.',
  alternates: {
    canonical: '/login',
  },
  openGraph: {
    title: 'Sign In - Luma AI Chat',
    description: 'Sign in to Luma with your Google account. Get your own dedicated AI assistant.',
    url: 'https://luma.om/login',
  },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
