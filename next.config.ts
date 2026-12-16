import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  output: "standalone",
  /* config options here */
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  // v83 security fix: stop advertising the framework (x-powered-by:
  // Next.js) on every response — one less free fingerprint for scanners.
  poweredByHeader: false,
  // v80 security fix: baseline security headers the app itself guarantees
  // (the Embarko edge adds a CSP on top of these). nosniff blocks MIME
  // confusion, DENY stops clickjacking of the medical UI, the referrer
  // policy keeps full URLs out of cross-origin referrer logs, HSTS pins
  // HTTPS, and the permissions policy locks down unused browser APIs.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ]
  },
  async rewrites() {
    // Clean crawlable URLs for the static policy pages in /public (payment
    // processors such as Razorpay require these linked in the footer).
    return [
      { source: "/privacy", destination: "/privacy.html" },
      { source: "/terms", destination: "/terms.html" },
      { source: "/refund-policy", destination: "/refund-policy.html" },
    ]
  },
}

export default nextConfig
