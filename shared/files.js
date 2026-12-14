// Upload rules for the whole site, used by the browser (early message) and the server (the real check).
const MB = 1024 * 1024
export const FILE_TYPES = {
  pdf: { mime: 'application/pdf', exts: ['.pdf'], maxMb: 10, label: 'PDF' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', exts: ['.docx'], maxMb: 10, label: 'DOCX' },
  png: { mime: 'image/png', exts: ['.png'], maxMb: 5, label: 'PNG' },
  jpg: { mime: 'image/jpeg', exts: ['.jpg', '.jpeg'], maxMb: 5, label: 'JPG' },
  mp4: { mime: 'video/mp4', exts: ['.mp4'], maxMb: 50, label: 'MP4' },
  webm: { mime: 'video/webm', exts: ['.webm'], maxMb: 50, label: 'WEBM' },
}
export const IMAGE_KINDS = ['png', 'jpg']
// what a post can hold: photos and short videos
export const MEDIA_KINDS = ['png', 'jpg', 'mp4', 'webm']
// post videos are stored with their extension (photos have none), so anyone holding the name knows which it is
export const isVideo = (name = '') => /\.(mp4|webm)($|[?#])/i.test(name)
export const DOC_KINDS = ['pdf', 'docx', 'png', 'jpg']
export const MAX_MB = Math.max(...Object.values(FILE_TYPES).map((t) => t.maxMb))

const extOf = (name = '') => (name.match(/\.[^.]+$/)?.[0] || '').toLowerCase()
export const kindOf = (name) => Object.keys(FILE_TYPES).find((k) => FILE_TYPES[k].exts.includes(extOf(name)))
export const acceptOf = (kinds = DOC_KINDS) => kinds.flatMap((k) => FILE_TYPES[k].exts).join(',')
export const limitText = (kinds = DOC_KINDS) => kinds.map((k) => `${FILE_TYPES[k].label} up to ${FILE_TYPES[k].maxMb} MB`).join(', ')

// Returns a message for a file we won't take, or '' when it is fine. `size` is skipped when unknown.
export function fileProblem({ name, type, size }, kinds = DOC_KINDS) {
  const kind = kindOf(name), t = FILE_TYPES[kind]
  const names = [...new Set(kinds.map((k) => FILE_TYPES[k].label))]
  const want = names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0]
  if (!kind || !kinds.includes(kind)) return `"${name}" is not allowed. Upload a ${want} file.`
  if (type && type !== t.mime) return `"${name}" doesn't match its .${extOf(name).slice(1)} extension. Upload a real ${t.label} file.`
  if (size != null && size > t.maxMb * MB) return `"${name}" is too big. ${t.label} files can be up to ${t.maxMb} MB.`
  if (size === 0) return `"${name}" is empty.`
  return ''
}
