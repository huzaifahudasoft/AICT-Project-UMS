import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  allowedDevOrigins: ['127.0.0.1', '*.e2b.app'],
  poweredByHeader: false,
  devIndicators: false,
};

// Keep the development server from writing tool-specific instructions into the checkout.
if (process.env.NODE_ENV === 'development') {
  nextConfig.agentRules = false;
  nextConfig.experimental = { agentUpgrade: false };
}

export default nextConfig;
