import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import express, { type NextFunction, type Request, type Response } from 'express'
import session from 'express-session'
import bcrypt from 'bcryptjs'
import { MulterError } from 'multer'
import { z } from 'zod'
import { actions, evidenceFields, fieldLabels, kinds, type Fields, type User } from '../shared/model.js'
import { Cases } from './cases.js'
import { inspectFile, multipart } from './documents.js'
import { AppError, Store } from './store.js'

declare module 'express-session' {
  interface SessionData { userId?:string }
}
type Account = User & {password_hash:string}
const id = z.string().regex(/^[a-zA-Z0-9-]{1,80}$/)
const version = z.number().int().min(0)
const expected = {expected_version:version,expected_revision:version}
const reason = z.string().trim().min(1).max(500)
const limits:Record<string,number> = {legal_name:200,trading_name:200,account_holder_name:200,contact_name:120,bank_name:120,contact_email:254}
const fields = z.object(Object.fromEntries(Object.keys(fieldLabels).map(key=>[key,z.string().max(limits[key]??200).optional()]))).strict()
const documentIds = z.array(id).max(10).refine(ids=>ids.length===new Set(ids).size,'Attachments must be unique.')
const draftSchema = z.strictObject({...expected,fields:fields.optional(),document_ids:documentIds.optional()})
const empty = z.strictObject({})
const expectedOnly = z.strictObject(expected)
const reviewSchema = z.strictObject({...expected,document_id:id,state:z.enum(['confirmed','unreadable']),fields:z.record(z.string().max(40),z.string().max(500)),reason})
const keySchema = z.string().regex(/^[a-zA-Z0-9._-]{1,120}$/)
const login = z.strictObject({email:z.email().max(254),password:z.string().min(1).max(72).refine(s=>Buffer.byteLength(s)<=72)})
const dummyPassword = bcrypt.hashSync('vendorcheck-unused-password',10)

export function createApi(cases:Cases) {
  const app = express()
  const store = cases.store
  const api = express.Router()
  app.disable('x-powered-by')
  api.use((_req,res,next)=>{
    res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer'})
    next()
  })
  api.use((req,_res,next)=>{
    if (!['GET','HEAD','OPTIONS'].includes(req.method) && req.get('X-VendorCheck')!=='1') {
      throw new AppError(403,'REQUEST_ORIGIN','This request did not come from the VendorCheck app.')
    }
    next()
  })
  api.use(express.json({limit:'64kb'}))
  api.use(session({
    name:'vendorcheck.session',secret:store.config.sessionSecret,resave:false,saveUninitialized:false,
    cookie:{httpOnly:true,sameSite:'strict',secure:'auto',maxAge:8*60*60*1000}
  }))
  api.post('/auth/login',async (req,res)=>{
    const {email,password} = login.parse(req.body)
    const matched = store.get<Account>('SELECT * FROM users WHERE email=?',email.toLowerCase())
    const verified = await bcrypt.compare(password,matched?.password_hash??dummyPassword)
    if (!matched || !verified) throw new AppError(401,'INVALID_LOGIN','The email or password is incorrect.')
    await new Promise<void>((resolve,reject)=>req.session.regenerate(error=>error?reject(error):resolve()))
    req.session.userId = matched.id
    await new Promise<void>((resolve,reject)=>req.session.save(error=>error?reject(error):resolve()))
    res.json({id:matched.id,role:matched.role,email:matched.email})
  })
  api.use((req,res,next)=>{
    const user = req.session.userId && store.get<User>('SELECT id,email,role FROM users WHERE id=?',req.session.userId)
    if (!user) throw new AppError(401,'AUTH_REQUIRED','Sign in to continue.')
    res.locals.user = user
    next()
  })
  const user = (res:Response) => res.locals.user as User
  const role = (required:User['role']) => (_req:Request,res:Response,next:NextFunction) => {
    if (user(res).role!==required) throw new AppError(403,'ROLE_REQUIRED',`This operation requires the ${required} role.`)
    next()
  }
  const caseId = (req:Request) => id.parse(req.params.id)
  const get = (req:Request,res:Response) => cases.access(caseId(req),user(res))
  const mutate = <T>(req:Request,res:Response,operation:string,payload:unknown,work:()=>T) => {
    const key = keySchema.parse(req.get('Idempotency-Key'))
    return store.transaction(()=>store.idempotent(`${user(res).id}:${operation}`,key,payload,work))
  }

  api.post('/auth/logout',async (req,res)=>{
    await new Promise<void>((resolve,reject)=>req.session.destroy(error=>error?reject(error):resolve()))
    res.clearCookie('vendorcheck.session').status(204).end()
  })
  api.get('/me',(_req,res)=>{res.json(user(res))})
  api.get('/cases',(req,res)=>{
    const query = typeof req.query.q==='string'?req.query.q.trim().toLowerCase():''
    const status = req.query.decision
    const owner = req.query.owner
    res.json(cases.list(user(res)).filter(c=>
      (!query||`${c.id} ${c.name}`.toLowerCase().includes(query))&&
      (!status||status===(c.decision??'draft'))&&(!owner||c.issues.some(issue=>issue.owner===owner))))
  })
  api.post('/cases',role('vendor'),(req,res)=>{
    const body = empty.parse(req.body??{})
    res.status(201).json(mutate(req,res,'create',body,()=>cases.create(user(res))))
  })
  api.get('/cases/:id',(req,res)=>{res.json(cases.detail(get(req,res),user(res)))})
  api.get('/cases/:id/versions/:v',(req,res)=>{
    const n = z.coerce.number().int().positive().parse(req.params.v)
    res.json(cases.version(get(req,res),user(res),n))
  })
  api.get('/cases/:id/notifications',(req,res)=>{res.json(cases.notifications(get(req,res)))})
  api.get('/cases/:id/audit',(req,res)=>{res.json(cases.timeline(get(req,res),user(res)))})
  api.patch('/cases/:id/draft',role('vendor'),(req,res)=>{
    const data = draftSchema.parse(req.body)
    res.json(store.transaction(()=>cases.save(get(req,res),user(res),data,{fields:data.fields as Fields|undefined,document_ids:data.document_ids})))
  })
  api.post('/cases/:id/documents',role('vendor'),(req,res,next)=>{get(req,res); next()},multipart,async (req,res)=>{
    const body = z.strictObject({
      expected_version:z.coerce.number().int().min(0),expected_revision:z.coerce.number().int().min(0),kind:z.enum(kindsToKeys())
    }).parse(req.body)
    const file = {...await inspectFile(req.file),kind:body.kind}
    let path:string|undefined
    try {
      const result = mutate(req,res,`upload:${caseId(req)}`,{body,...file,bytes:store.fingerprint(file.bytes.toString('base64'))},
        ()=>cases.upload(get(req,res),user(res),body,file,written=>{path=written}))
      res.status(201).json(result)
    } catch (error) {
      if (path) rmSync(path,{force:true})
      throw error
    }
  })
  api.get('/documents/:id',(req,res,next)=>{
    const {path,doc} = store.transaction(()=>cases.download(user(res),id.parse(req.params.id)))
    res.set('Content-Security-Policy',"default-src 'none'; sandbox")
    res.type(doc.media_type)
    res.download(path,doc.original_name,{headers:{'Cache-Control':'no-store','Content-Type':doc.media_type}},error=>{if(error)next(error)})
  })
  api.post('/cases/:id/submit',role('vendor'),(req,res)=>{
    const body = expectedOnly.parse(req.body)
    res.json(mutate(req,res,`submit:${caseId(req)}`,body,()=>cases.submit(get(req,res),user(res),body)))
  })
  api.post('/cases/:id/evidence-reviews',role('reviewer'),(req,res)=>{
    const body = reviewSchema.parse(req.body)
    res.json(mutate(req,res,`evidence:${caseId(req)}`,body,()=>{
      const c = get(req,res)
      const doc = cases.document(c,user(res),body.document_id)
      if (Object.keys(body.fields).some(key=>!evidenceFields[doc.kind].includes(key))) throw new AppError(400,'EVIDENCE_FIELDS','One or more fields do not apply to this document type.')
      const expiry = body.fields.expiry
      if (expiry && !z.iso.date().safeParse(expiry).success) throw new AppError(400,'INVALID_EXPIRY','Use a valid expiry date in YYYY-MM-DD format.',{expiry:'Enter a valid date.'})
      return cases.review(c,user(res),body,{...body,fields:body.state==='unreadable'?{}:body.fields})
    }))
  })
  api.post('/cases/:id/review-actions',role('reviewer'),(req,res)=>{
    const body = z.strictObject({...expected,type:z.enum(Object.keys(actions) as (keyof typeof actions)[]),reason}).parse(req.body)
    res.json(mutate(req,res,`action:${caseId(req)}`,body,()=>cases.action(get(req,res),user(res),body,body.type,body.reason)))
  })
  api.post('/cases/:id/evaluate',role('reviewer'),(req,res)=>{
    const body = expectedOnly.parse(req.body)
    res.json(mutate(req,res,`evaluate:${caseId(req)}`,body,()=>cases.retry(get(req,res),user(res),body)))
  })
  api.post('/cases/:id/reopen',role('reviewer'),(req,res)=>{
    const body = z.strictObject({...expected,reason}).parse(req.body)
    res.json(mutate(req,res,`reopen:${caseId(req)}`,body,()=>cases.reopen(get(req,res),user(res),body,body.reason)))
  })
  api.use((_req,_res)=>{throw new AppError(404,'NOT_FOUND','This API route does not exist.')})
  api.use((error:unknown,_req:Request,res:Response,next:NextFunction)=>{
    if (res.headersSent) {next(error); return}
    if (error instanceof AppError) {
      res.status(error.status).json({code:error.code,message:error.message,field_errors:error.fields})
    } else if (error instanceof z.ZodError) {
      res.status(400).json({code:'INVALID_REQUEST',message:'Check the request fields and try again.',
        field_errors:Object.fromEntries(error.issues.map(issue=>[issue.path.join('.')||'request',issue.code==='unrecognized_keys'?'Unexpected field.':issue.message]))})
    } else if (error instanceof MulterError) {
      const oversized = error.code==='LIMIT_FILE_SIZE'
      res.status(oversized?413:400).json({code:oversized?'FILE_TOO_LARGE':'INVALID_UPLOAD',message:oversized?'Each file must be 10 MiB or smaller.':'Check the file and upload fields.'})
    } else if (error && typeof error==='object' && 'type' in error && (error.type==='entity.parse.failed'||error.type==='entity.too.large')) {
      const oversized = error.type==='entity.too.large'
      res.status(oversized?413:400).json({code:oversized?'REQUEST_TOO_LARGE':'INVALID_JSON',message:oversized?'The request is too large.':'The request body is not valid JSON.'})
    } else {
      const correlation_id = randomUUID()
      console.error('VendorCheck API failure',correlation_id,error instanceof Error?error.name:'UnknownError')
      res.status(500).json({code:'INTERNAL_ERROR',message:'The operation could not be completed.',correlation_id})
    }
  })
  app.use('/api',api)
  return app
}

function kindsToKeys() { return Object.keys(kinds) as (keyof typeof kinds)[] }
