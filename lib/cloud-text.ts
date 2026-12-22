// Send only the inputs for the user's current task. Filters reduce accidental
// disclosure. They cannot reliably anonymize free text.
export const containsContact = (s:string)=> /@|https?:|www\.|\b(?:linkedin|github)\.com|(?:\d[(). +\-]*){8}|\b(?:address|full name|first name|last name|contact number|email|telephone|postal code|mobile|phone)\s*[:=]|\bsk-[a-z0-9_-]{10,}/i.test(s)
export const redact = (s:string)=>s.replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+|\bsk-[a-z0-9_-]{10,}|(?:\d[(). +\-]*){8,}/gi,'[removed]')
export function batchAnswers(raw:string,count:number){
 try{
 const v=JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,""))
 if(Array.isArray(v)&&v.length===count&&v.every(s=>typeof s==="string"&&s.length<100))return v as string[]
 }catch{/* reject partial and misaligned replies */}
 throw Error("The AI returned an incomplete or unexpected list. No suggestions were applied. Retry or review manually.")
}
