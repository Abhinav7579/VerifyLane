import { extname } from 'node:path'
import { fileTypeFromBuffer } from 'file-type'
import multer from 'multer'
import { AppError } from './store.js'

export const multipart = multer({
  storage:multer.memoryStorage(), limits:{fileSize:10*1024*1024,files:1,fields:3,fieldSize:300,parts:5}
}).single('file')

export async function inspectFile(file:Express.Multer.File|undefined) {
  if (!file) throw new AppError(400,'FILE_REQUIRED','Select a file to upload.')
  const allowed:Record<string,string> = {'.pdf':'application/pdf','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg'}
  let detected
  try { detected = await fileTypeFromBuffer(file.buffer) } catch { /* Truncated input. */ }
  const extension = extname(file.originalname).toLowerCase()
  if (!detected || allowed[extension]!==detected.mime || file.mimetype!==detected.mime) {
    throw new AppError(415,'UNSUPPORTED_FILE','Upload a valid PDF, PNG or JPEG with the matching extension.')
  }
  const name = file.originalname.split(/[\\/]/).pop()!.replace(/[\x00-\x1F\x7F]/g,'').slice(0,200)
  return {name,mediaType:detected.mime,bytes:file.buffer}
}
