import path from "node:path";
import type { NextConfig } from "next";
import { temboApiUrl } from "./lib/env";

// The Docker image (see the Dockerfile) asks for a server with only the files it uses, traced from the repo root
const standalone = process.env.NEXT_OUTPUT === "standalone";

const nextConfig: NextConfig = {
  ...(standalone && { output: "standalone", outputFileTracingRoot: path.join(__dirname, "../..") }),
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@workspace/ui"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Visitors who are not signed in send these two, so they do not go through app/api/tembo
  rewrites: async () => [
    { source: "/api/analytics/:path*", destination: `${temboApiUrl}/api/analytics/:path*` },
    { source: "/api/consent/:path*", destination: `${temboApiUrl}/api/consent/:path*` },
  ],
  // Addresses from before the dashboard was at "/"
  redirects: async () => [
    { source: "/account", destination: "/", permanent: false },
    { source: "/account/settings", destination: "/settings", permanent: false },
    { source: "/dashboard", destination: "/", permanent: false },
  ],
};

export default nextConfig;
