import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Karteikasten', robots: { index: false, follow: false }, openGraph: null, twitter: null };
export default function Layout({ children }: LayoutProps<'/invite'>) {
  return children;
}
