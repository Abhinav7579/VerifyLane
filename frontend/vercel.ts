const value = process.env.BACKEND_ORIGIN
if (!value) throw new Error('Set BACKEND_ORIGIN to the HTTPS URL of your Render web service.')
const backend = new URL(value)
if (backend.protocol !== 'https:' || backend.username || backend.password || backend.search || backend.hash || backend.pathname !== '/') {
  throw new Error('BACKEND_ORIGIN must be an HTTPS origin, such as https://your-service.onrender.com.')
}

export const config = {
  framework: 'vite',
  buildCommand: 'npm run build',
  outputDirectory: 'dist',
  rewrites: [
    {source:'/api/:path*',destination:backend.origin+'/api/:path*'},
    {source:'/(.*)',destination:'/index.html'}
  ]
}
