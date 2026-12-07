/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  // Every route is exported as its own folder (dashboard/index.html), so the
  // Tauri asset resolver finds dashboard.html directly. Without this the
  // webview asks for the extensionless asset and only a fallback saves it,
  // which is what bricked the app after a webview reload.
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
  experimental: {
    // Marks this upgrade as a security-driven agent upgrade so telemetry
    // distinguishes patch/security bumps from feature upgrades.
    agentUpgrade: 'security',
    // Faster compiles and smaller client bundles: these two packages ship
    // hundreds of named exports (every icon, every chart), and Next rewrites
    // each import to the exact module instead of pulling the barrel file.
    optimizePackageImports: ['lucide-react', 'recharts'],
  },
}

module.exports = nextConfig