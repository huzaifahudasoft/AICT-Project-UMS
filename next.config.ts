import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  allowedDevOrigins: ['127.0.0.1', '*.e2b.app'],
  poweredByHeader: false,
  serverExternalPackages: ['mongodb-connection-string-url'],
  devIndicators: false,
  headers() {
    const script =
      process.env.NODE_ENV === 'development'
        ? "'self' 'unsafe-inline' 'unsafe-eval'"
        : "'self' 'unsafe-inline'";
    return Promise.resolve([
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          {
            key: 'Content-Security-Policy',
            value: `default-src 'self'; script-src ${script}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`,
          },
        ],
      },
    ]);
  },
};

// Keep the development server from writing tool-specific instructions into the checkout.
if (process.env.NODE_ENV === 'development') {
  nextConfig.agentRules = false;
  nextConfig.experimental = { agentUpgrade: false };
}

export default nextConfig;
