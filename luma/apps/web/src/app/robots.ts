import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/login', '/privacy', '/terms'],
        disallow: ['/chat', '/settings', '/api/'],
      },
    ],
    sitemap: 'https://luma.om/sitemap.xml',
  };
}
