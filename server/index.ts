import { createServer } from 'node:http'
import { resolve } from 'node:path'
import express from 'express'
import { Cases } from './cases.js'
import { createApi } from './api.js'
import { loadConfig } from './config.js'
import { Store } from './store.js'

const config = loadConfig()
const app = createApi(new Cases(new Store(config)))
const http = createServer(app)
if (process.argv.includes('--dev')) {
  const {createServer:createVite} = await import('vite')
  const vite = await createVite({server:{middlewareMode:{server:http},hmr:{server:http}},appType:'spa'})
  app.use(vite.middlewares)
} else {
  const dist = resolve('dist')
  app.use(express.static(dist))
  app.get('/{*path}',(_req,res)=>{res.sendFile(resolve(dist,'index.html'))})
}
const port = Number(process.env.PORT??4173)
http.listen(port,'127.0.0.1',()=>console.log(`VendorCheck running at http://127.0.0.1:${port}`))
