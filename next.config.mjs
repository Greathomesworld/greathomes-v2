import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';
import { isAiStudioRuntime, isProductionRuntime } from './src/lib/runtimeEnv.mjs';

export default function (phase) {
  const isDev = phase === PHASE_DEVELOPMENT_SERVER;

  /** @type {import('next').NextConfig} */
  const nextConfig = {
    distDir: isDev ? '.next-dev' : '.next',
    reactStrictMode: true,
    devIndicators: false,
    onDemandEntries: {
      maxInactiveAge: 20 * 1000,
      pagesBufferLength: 2,
    },
    // Ensure search engine, AI, and social crawlers receive blocking <head> metadata instead of streamed <body> tags
    htmlLimitedBots:
      /Googlebot|Google-InspectionTool|Storebot-Google|AdsBot-Google|Mediapartners-Google|Bingbot|Slurp|DuckDuckBot|Baiduspider|YandexBot|Applebot|GPTBot|ClaudeBot|PerplexityBot|OAI-SearchBot|facebookexternalhit|Twitterbot|LinkedInBot|Slackbot|WhatsApp|Discordbot|TelegramBot/i,
    async headers() {
      const noIndexHeader = [
        {
          key: 'X-Robots-Tag',
          value: 'noindex, nofollow',
        },
      ];

      const isAiStudioSandbox = isAiStudioRuntime(process.env);
      const isProdRuntime = !isDev && isProductionRuntime(process.env);

      // Production uses strict active directives with no unsafe-eval and no third-party framing.
      // Note: Removing 'unsafe-inline' from script-src requires nonce-based rendering across Next.js App Router
      // and GoogleAnalytics; nonces are tracked as a separate architectural dependency so static/ISR routes remain intact.
      const productionCspDirectives = [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://*.googletagmanager.com https://*.google-analytics.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https://images.unsplash.com https://media.greathomes.co.in https://*.r2.dev https://*.r2.cloudflarestorage.com https://basemaps.cartocdn.com https://*.basemaps.cartocdn.com https://*.google-analytics.com https://*.googletagmanager.com https://img.youtube.com https://i.ytimg.com",
        "media-src 'self' blob: https://media.greathomes.co.in https://*.r2.dev https://*.r2.cloudflarestorage.com",
        "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com",
        "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://basemaps.cartocdn.com https://*.basemaps.cartocdn.com https://*.r2.dev https://*.r2.cloudflarestorage.com https://nominatim.openstreetmap.org",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "frame-ancestors 'self'",
        "base-uri 'self'",
        "form-action 'self'",
        'upgrade-insecure-requests',
      ].join('; ');

      const cspReportOnlyDirectives = [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://*.googletagmanager.com https://*.google-analytics.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https://images.unsplash.com https://media.greathomes.co.in https://*.r2.dev https://*.r2.cloudflarestorage.com https://basemaps.cartocdn.com https://*.basemaps.cartocdn.com https://*.google-analytics.com https://*.googletagmanager.com https://img.youtube.com https://i.ytimg.com",
        "media-src 'self' blob: https://media.greathomes.co.in https://*.r2.dev https://*.r2.cloudflarestorage.com",
        "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com",
        "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://basemaps.cartocdn.com https://*.basemaps.cartocdn.com https://*.r2.dev https://*.r2.cloudflarestorage.com https://nominatim.openstreetmap.org",
        "worker-src 'self' blob:",
        "object-src 'none'",
        isAiStudioSandbox
          ? "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com"
          : "frame-ancestors 'self'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ');

      const globalSecurityHeaders = [
        {
          key: 'X-Content-Type-Options',
          value: 'nosniff',
        },
        {
          key: 'Referrer-Policy',
          value: 'strict-origin-when-cross-origin',
        },
        {
          key: 'Permissions-Policy',
          value: 'camera=(), microphone=(), geolocation=(self), payment=()',
        },
        {
          key: 'Strict-Transport-Security',
          value: 'max-age=31536000; includeSubDomains',
        },
        ...(isProdRuntime
          ? [
              {
                key: 'X-Frame-Options',
                value: 'SAMEORIGIN',
              },
              {
                key: 'Content-Security-Policy',
                value: productionCspDirectives,
              },
            ]
          : [
              {
                key: 'Content-Security-Policy-Report-Only',
                value: cspReportOnlyDirectives,
              },
            ]),
      ];

      return [
        {
          source: '/(.*)',
          headers: globalSecurityHeaders,
        },
        ...(isDev
          ? [
              {
                source: '/_next/static/chunks/:path*',
                headers: [
                  {
                    key: 'Cache-Control',
                    value: 'no-store, must-revalidate',
                  },
                ],
              },
            ]
          : []),
        { source: '/api/:path*', headers: noIndexHeader },
        { source: '/admin/:path*', headers: noIndexHeader },
        { source: '/account/:path*', headers: noIndexHeader },
        { source: '/my-properties/:path*', headers: noIndexHeader },
        { source: '/compare/:path*', headers: noIndexHeader },
        { source: '/post-property/new/:path*', headers: noIndexHeader },
        { source: '/compression-gallery/:path*', headers: noIndexHeader },
      ];
    },
    async redirects() {
      return [
        {
          source: '/resale/:slug',
          destination: '/buy/:slug',
          permanent: true,
        },
        {
          source: '/locations/newtown',
          destination: '/locations/new-town',
          permanent: true,
        },
        {
          source: '/locations/new-town-kolkata',
          destination: '/locations/new-town',
          permanent: true,
        },
        {
          source: '/locations/rajarhat-main-road',
          destination: '/locations/rajarhat',
          permanent: true,
        },
        {
          source: '/locations/rajarhat-chowmatha',
          destination: '/locations/rajarhat',
          permanent: true,
        },
        {
          source: '/locations/calcutta',
          destination: '/locations/kolkata',
          permanent: true,
        },
        {
          source: '/locations/greater-kolkata',
          destination: '/locations/kolkata',
          permanent: true,
        },
      ];
    },
    async rewrites() {
      return {
        beforeFiles: [
          {
            source: '/admin/intelligence/customers/:id',
            destination: '/admin/intelligence/customer-detail?id=:id',
          },
          {
            source: '/api/admin/customer-intelligence/customers/:id/interests',
            destination: '/api/admin/customer-intelligence/customer-interests?customerId=:id',
          },
          {
            source: '/api/admin/customer-intelligence/customers/:id/interests/:interestId',
            destination:
              '/api/admin/customer-intelligence/customer-interests-item?customerId=:id&interestId=:interestId',
          },
        ],
      };
    },
    images: {
      loader: 'custom',
      loaderFile: './src/lib/imageLoader.ts',
      remotePatterns: [
        {
          protocol: 'https',
          hostname: 'images.unsplash.com',
          port: '',
          pathname: '/**',
        },
        {
          protocol: 'https',
          hostname: 'media.greathomes.co.in',
          port: '',
          pathname: '/**',
        },
        {
          protocol: 'https',
          hostname: 'pub-8e680bcad96e4b29adac1756755a344b.r2.dev',
          port: '',
          pathname: '/**',
        },
        {
          protocol: 'https',
          hostname: '*.r2.dev',
          port: '',
          pathname: '/**',
        },
        {
          protocol: 'https',
          hostname: '*.r2.cloudflarestorage.com',
          port: '',
          pathname: '/**',
        },
      ],
    },
    serverExternalPackages: [
      '@aws-sdk/client-s3',
      '@aws-sdk/s3-request-presigner',
      'sharp',
      'pg',
      '@react-pdf/renderer',
      '@react-pdf/font',
      'pdfkit',
      'yoga-layout',
    ],
    outputFileTracingIncludes: {
      '/api/admin/portfolios/[id]/versions/generate': [
        './src/domain/portfolios/pdf/fonts/**/*',
        './src/domain/portfolios/pdf/assets/**/*',
        './node_modules/pdfkit/js/standard-fonts/**/*',
      ],
      '/api/admin/portfolios/[id]/versions/[versionId]/generate': [
        './src/domain/portfolios/pdf/fonts/**/*',
        './src/domain/portfolios/pdf/assets/**/*',
        './node_modules/pdfkit/js/standard-fonts/**/*',
      ],
    },
    productionBrowserSourceMaps: false,
    eslint: {
      // Typechecking and ESLint run explicitly via `npm run lint` with a bounded 1024MB heap;
      // skipping the duplicate child worker inside `next build` in AI Studio prevents 4GB container OOMs.
      ignoreDuringBuilds: Boolean(process.env.K_SERVICE) && !process.env.VERCEL,
    },
    typescript: {
      ignoreBuildErrors: Boolean(process.env.K_SERVICE) && !process.env.VERCEL,
    },
    experimental: {
      webpackMemoryOptimizations: true,
      webpackBuildWorker: false,
      cpus: 1,
      workerThreads: false,
      parallelServerCompiles: false,
      parallelServerBuildTraces: false,
      optimizePackageImports: ['lucide-react', 'recharts'],
      serverActions: {
        allowedOrigins: [
          '*.run.app',
          '*.asia-east1.run.app',
          '*.asia-southeast1.run.app',
          'localhost:3000',
          '127.0.0.1:3000',
        ],
      },
    },
    webpack: (config, { dev }) => {
      if (process.env.K_SERVICE && !process.env.VERCEL) {
        // Avoid holding large serialized AST packfiles and heavy source maps
        // in RAM / RAM-backed container overlayfs during 4GB sandbox dev & build
        config.cache = false;
        if (dev) {
          config.devtool = false;
        }
      }
      return config;
    },
    transpilePackages: ['motion'],
  };

  return nextConfig;
}
