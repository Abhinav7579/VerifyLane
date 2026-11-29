import { createServer } from 'node:http'
import { Cases } from './cases.js'
import { createApi } from './api.js'
import { loadConfig } from './config.js'
import { Store } from './store.js'

const config = loadConfig()
const cases = new Cases(await Store.connect(config))
await cases.checkPendingUploads()
const app = createApi(cases)
app.get('/healthz',(_req,res)=>{res.json({status:'ok'})})
const http = createServer(app)
const port = Number(process.env.PORT??4173)
const host = process.env.HOST ?? (process.env.NODE_ENV==='production'?'0.0.0.0':'127.0.0.1')
http.listen(port,host,()=>console.log(`VerifyLane running at http://${host}:${port}`))
