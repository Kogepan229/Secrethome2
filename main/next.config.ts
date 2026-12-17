import { URL } from "node:url";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

module.exports = (phase: string) => {
  const nextConfig: NextConfig = {
    experimental: {
      agentFeedback: true,
      agentUpgrade: "latest",
    },
    images: {
      remotePatterns: [new URL("http://localhost:20081/files/**")],
      dangerouslyAllowLocalIP: phase === PHASE_DEVELOPMENT_SERVER,
    },
    turbopack: {
      rules: {
        "*.svg": {
          loaders: ["@svgr/webpack"],
          as: "*.js",
        },
      },
    },
  };

  return nextConfig;
};
