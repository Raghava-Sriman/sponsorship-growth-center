import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // PGlite (local/offline backend) and ExcelJS run in Node; keep them out of the bundle.
  serverExternalPackages: ['@electric-sql/pglite', 'exceljs'],
  // The local PGlite backend reads the dataset at runtime.
  outputFileTracingIncludes: { '/**': ['./data/Sponsor_Dataset.xlsx', './sql/*.sql'] },
};

export default nextConfig;
