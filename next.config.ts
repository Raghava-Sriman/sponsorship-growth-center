import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Tests run their own dev server; a separate folder keeps it from overwriting a production build.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // PGlite (local/offline backend) and ExcelJS run in Node; keep them out of the bundle.
  serverExternalPackages: ['@electric-sql/pglite', 'exceljs'],
  async rewrites() { return [{ source: '/favicon.ico', destination: '/icon.svg' }]; },
  // The local PGlite backend reads the dataset at runtime.
  outputFileTracingIncludes: { '/**': ['./data/Sponsor_Dataset.xlsx', './sql/*.sql'] },
};

export default nextConfig;
