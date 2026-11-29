export class ApiError extends Error {
  constructor(public status:number,message:string,public fields?:Record<string,string>) {super(message)}
}

export async function api<T>(path:string,method='GET',body?:unknown):Promise<T> {
  const headers:Record<string,string> = {}
  if (method!=='GET') headers['X-VendorCheck']='1'
  if (method==='POST') headers['Idempotency-Key']=crypto.randomUUID()
  if (body!==undefined && !(body instanceof FormData)) headers['Content-Type']='application/json'
  const options = {method,headers,body:body instanceof FormData?body:body===undefined?undefined:JSON.stringify(body)}
  const url = `/api${path}`
  let response:Response
  try { response = await fetch(url,options) }
  catch (error) {
    if (method!=='POST'||path.startsWith('/auth/')) throw error
    response = await fetch(url,options)
  }
  if (response.status===204) return undefined as T
  const data = await response.json()
  if (!response.ok) throw new ApiError(response.status,data.message,data.field_errors)
  return data
}

export function errorText(error:unknown) {
  if (error instanceof ApiError && error.fields) {
    return [error.message,...Object.entries(error.fields).map(([field,message])=>`${field.replaceAll('_',' ')}. ${message}`)].join(' ')
  }
  return error instanceof Error?error.message:'The operation could not be completed.'
}
