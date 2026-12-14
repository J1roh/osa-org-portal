// One HTML cleaner for every rich text editor (help articles, announcements).
// Only what the editor can make survives; scripts, styles, event handlers and javascript: links are dropped.
import sanitizeHtml from 'sanitize-html'

const SIZES = ['text-sm', 'text-lg', 'text-xl'] // older announcements used size spans; still shown

export const cleanRich = (html) => sanitizeHtml(String(html || '').replace(/\u200B/g, ''), {
  allowedTags: ['p', 'br', 'div', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'code', 'pre', 'ul', 'ol', 'li', 'blockquote', 'h2', 'h3', 'h4', 'small', 'a', 'span'],
  allowedAttributes: { a: ['href', 'rel', 'target'], span: ['class'], blockquote: ['class'], p: ['class'] },
  allowedClasses: { span: [...SIZES, 'spoiler'], blockquote: ['callout'], p: ['subtext'] },
  allowedSchemes: ['http', 'https', 'mailto'], // relative links (/help/...) are always kept
  // Links to other sites must not pass on the portal's page or rank
  transformTags: { a: (tag, { href = '' }) => ({ tagName: 'a', attribs: /^(https?:)?\/\//.test(href) ? { href, rel: 'noopener nofollow ugc', target: '_blank' } : { href } }) },
})
// Plain text of rich HTML, for length limits and "is it empty" checks
export const plainRich = (html) => sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} }).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim()
