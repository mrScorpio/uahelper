import type { NextConfig } from "next";

const backendURL = (process.env.API_BACKEND_URL ?? "http://localhost:22222").replace(/\/$/, "");

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backendURL}/api/:path*` }];
  },
};

export default nextConfig;
