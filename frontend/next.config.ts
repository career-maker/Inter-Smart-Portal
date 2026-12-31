import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  compress: true,
  poweredByHeader: false,
  experimental: {
    optimizePackageImports: [
      "lucide-react",
      "date-fns",
      "framer-motion",
      "@tanstack/react-query",
      "clsx",
      "tailwind-merge",
    ],
  },
  async redirects() {
    return [
      {
        source: "/project-management/addons",
        destination: "/addons",
        permanent: true,
      },
      {
        source: "/project-management/addons/:path*",
        destination: "/addons/:path*",
        permanent: true,
      },
      {
        source: "/project-management/bugzilla",
        destination: "/project-management/bugsmart",
        permanent: true,
      },
      {
        source: "/project-management/bugzilla/:path*",
        destination: "/project-management/bugsmart/:path*",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/uploads/:path*",
        destination: "https://workplace.intersmart.in/api/api/uploads/:path*",
      },
      {
        source: "/api/uploads/:path*",
        destination: "https://workplace.intersmart.in/api/api/uploads/:path*",
      },
      {
        source: "/api/api/uploads/:path*",
        destination: "https://workplace.intersmart.in/api/api/uploads/:path*",
      },
      {
        source: "/api/v1/biometric/ingest",
        destination: "https://workplace.intersmart.in/api/api/v1/biometric/ingest",
      },
      {
        source: "/api/api/v1/biometric/ingest",
        destination: "https://workplace.intersmart.in/api/api/v1/biometric/ingest",
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self' https://*.intersmart.in https://workplace.intersmart.in https://www.workplace.intersmart.in" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
        ],
      },
      {
        // Hand and eye control: 26 MB of recognition files in a versioned folder, downloaded once.
        source: "/vision/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        source: "/games/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self' https://*.intersmart.in https://workplace.intersmart.in https://www.workplace.intersmart.in" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate, max-age=0" },
          { key: "Pragma", value: "no-cache" },
        ],
      },
    ];
  },
};

export default nextConfig;
