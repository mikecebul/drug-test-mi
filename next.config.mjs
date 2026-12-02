import { withPayload } from '@payloadcms/next/withPayload'
import redirects from './redirects.js'
import { withSentryConfig } from '@sentry/nextjs'

const baseUrl = process.env.NEXT_PUBLIC_SERVER_URL

/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  experimental: {
    serverActions: {
      bodySizeLimit: '10mb',
    },
  },
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  // PDF.js is server-only and dynamically loads its legacy worker/runtime files.
  serverExternalPackages: ['pdfjs-dist', '@napi-rs/canvas'],
  images: {
    remotePatterns: [
      ...[
        baseUrl,
        'https://maps.googleapis.com',
        process.env.NEXT_PUBLIC_S3_HOSTNAME ? `https://${process.env.NEXT_PUBLIC_S3_HOSTNAME}` : null,
      ]
        .filter(Boolean)
        .map((item) => {
          try {
            const url = new URL(item)
            return {
              hostname: url.hostname,
              protocol: url.protocol.replace(':', ''),
            }
          } catch (_error) {
            console.warn(`Invalid URL: ${item}`)
            return null
          }
        })
        .filter(Boolean),
    ],
  },
  reactStrictMode: true,
  redirects,
}

// Sentry Configuration
const sentryConfig = {
  silent: !process.env.CI,
  sourcemaps: { disable: true },
  release: { create: false, finalize: false },
  useRunAfterProductionCompileHook: false,
  reactComponentAnnotation: {
    enabled: true,
  },
  disableLogger: true,
}

export default withSentryConfig(withPayload(nextConfig, { devBundleServerPackages: false }), sentryConfig)
