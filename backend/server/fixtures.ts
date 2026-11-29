import { evidenceFields, kinds, type Fields, type Kind } from '../shared/model.js'

export * from '../shared/demo.js'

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
