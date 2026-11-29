import type { Fields, Kind } from './model.js'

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
