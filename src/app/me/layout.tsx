import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Me · Karteikasten', robots: { index: false, follow: false }, openGraph: null, twitter: null };
export default function Layout({ children }: LayoutProps<'/me'>) {
  return children;
}
