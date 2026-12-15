import type { NextConfig } from "next";

const config: NextConfig = {
  outputFileTracingIncludes: { "/api/problem-bank": ["./public/bank-assets/*.bin"] },
  async rewrites() {
    return ["ar-game","ar-lab"].map(path=>({source:"/"+path,destination:"/"+path+".html"}));
  },
};
export default config;
