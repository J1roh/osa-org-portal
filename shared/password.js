// Minimum password strength, shared by the server (enforced) and the web app (live hint).
// At least 10 characters, with 3 of: lowercase, uppercase, number, symbol. Not the username.
export const PASSWORD_RULE = 'At least 10 characters, using 3 of: lowercase, uppercase, number, symbol'

export function passwordProblem(pw = '', username = '') {
  if (pw.length < 10) return 'Use at least 10 characters'
  if (pw.length > 200) return 'Use at most 200 characters'
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length
  if (kinds < 3) return 'Mix at least 3 of: lowercase, uppercase, numbers, symbols'
  if (username && pw.toLowerCase().includes(username.toLowerCase())) return 'Do not use your username in your password'
  return ''
}
