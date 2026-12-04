import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Friends · Karteikasten', robots: { index: false, follow: false }, openGraph: null, twitter: null };
export default function Layout({ children }: LayoutProps<'/friends'>) {
  return children;
}
