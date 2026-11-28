import { evidenceFields, kinds, type Fields, type Kind } from '../shared/model.js'

export const companies = {
  clearfield:'Clearfield Office Limited', missing:'Juniper Paper Limited', harbor:'Harbor Closed Limited',
  northstar:'Northstar Trading Limited', meadow:'Meadow Office Limited', ridge:'Ridge Equipment Limited',
  shared:'Alder Services Limited', brookline:'Brookline Supplies Limited', registry:'Willow Industrial Limited',
  expired:'Elm Workshop Limited'
}
export const registrations = {clearfield:100,missing:106,harbor:199,northstar:101,meadow:102,ridge:103,shared:104,brookline:105,registry:107,expired:108}
export type Fixture = keyof typeof companies
export const required:Kind[] = ['company_registration','tax_certificate','bank_proof']
export const register = (n:number) => `REG-${String(n).padStart(6,'0')}`
export const account = (n:number) => `ACCT-${String(n).padStart(10,'0')}`
export function business(fixture:Fixture):Fields {
  const n = registrations[fixture]
  return {
    legal_name:companies[fixture],trading_name:fixture==='northstar'?'Northstar Supplies':'',entity_type:'registered_company',
    registration_country:'DEMO',registration_number:register(n),address_line1:'10 Example Road',city:'Demo City',postal_code:'000001',
    contact_name:'Demo Contact',contact_email:`${fixture}@example.test`,
    tax_country:'DEMO',tax_type:'DEMO_TAX',tax_number:`TAX-${String(n).padStart(8,'0')}`,
    account_holder_name:fixture==='shared'?companies.ridge:companies[fixture],bank_country:'DEMO',bank_name:'Demo Bank',
    account_identifier:account(fixture==='shared'?103:n),routing_identifier:`ROUTE-${fixture==='shared'?'0103':String(n).padStart(4,'0')}`
  }
}
export function fixtureEvidence(fields:Fields,kind:Kind,overrides:Fields={}):Fields {
  return Object.fromEntries(evidenceFields[kind].map(key=>[key,overrides[key]??fields[key]??'']))
}
const printable = (value:string) => value.replace(/[^\x20-\x7E]/g,'?').replace(/[\\()]/g,'\\$&')
export function syntheticPdf(kind:Kind, fields:Fields) {
  const lines = ['SYNTHETIC DOCUMENT - DEMO ONLY',kinds[kind],...Object.entries(fields).filter(([,v])=>v).map(([k,v])=>`${k.replaceAll('_',' ')}: ${v}`)]
  const commands = `BT /F1 15 Tf 56 730 Td 24 TL ${lines.map((line,i)=>`${i?'T* /F1 11 Tf ':''}(${printable(line)}) Tj`).join('\n')} ET`
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${commands.length} >>\nstream\n${commands}\nendstream`]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((object,index)=>{
    const start = pdf.length
    pdf += `${index+1} 0 obj\n${object}\nendobj\n`
    return start
  })
  const xref = pdf.length
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map(offset=>`${String(offset).padStart(10,'0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf,'ascii')
}
