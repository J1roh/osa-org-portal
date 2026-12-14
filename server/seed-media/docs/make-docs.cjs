// Generates sample (demo) requirement PDFs per organization, modeled on the OSA form layout
// (FM-USTP-OSA header block, as in the SARF and budget matrix templates). Every page carries a SAMPLE mark.
const pp = require('C:/Users/User/AppData/Local/Temp/claude/s/996711530322/scratchpad/node_modules/puppeteer-core')
const fs = require('fs'), path = require('path')
const OUT = 'C:/Users/User/Desktop/JIROH FIlES/Coding Stuff/Websites/FDS - OSA/Portal/server/seed-media/docs'
const AY = 'A.Y. 2026-2027'

const ORGS = [
  { acr: 'CS3', name: 'Computer Science Student Society', type: 'Academic', college: 'College of Information Technology and Computing', pres: 'Juan Dela Cruz', vp: 'Yrika Caalim', sec: 'Leann Ang', tres: 'Tudor Pagalan', aud: 'Ira Narisma', adv: 'Prof. Ramon S. Villareal, MSCS', founded: 2012, members: 214, fb: 'facebook.com/cs3.ustpcdo', mission: 'To develop competent and socially responsible computer scientists through workshops, competitions and community outreach.', projects: [['Freshmen Coding Bootcamp', 'August 2026', 'Cafet Hall', '120 first-year students'], ['CS Week 2026: Hackathon', 'October 2026', 'ICT Building', '34 teams'], ['Intro to Git Workshop', 'November 2026', 'Lab 3, ICT Building', '60 students']] },
  { acr: 'KDT', name: 'Kalambuan Dance Troupe', type: 'Cultural', college: 'Office of Student Affairs (university-wide)', pres: 'Maria Santos', vp: 'Via Preciado', sec: 'Krystal Bacalso', tres: 'Harvey Magarin', aud: 'Allen Roldan', adv: 'Ms. Liza M. Dumaguing, MAEd', founded: 2005, members: 48, fb: 'facebook.com/kalambuan.ustp', mission: 'To preserve and promote Filipino folk and contemporary dance through performance and training.', projects: [['Second-Semester Auditions', 'January 2026', 'Gymnasium', '85 auditionees'], ['Kahimunan Festival Performance', 'March 2026', 'City Hall Grounds', '30 dancers'], ['Dance Clinic for Freshmen', 'September 2026', 'Gymnasium', '40 students']] },
  { acr: 'CFF', name: 'Campus Faith Fellowship', type: 'Religious', college: 'Office of Student Affairs (university-wide)', pres: 'Pedro Reyes', vp: 'Shekinah Cañete', sec: 'Luis Lomopog', tres: 'Nathaniel Beatisula', aud: 'Aryesha Macasero', adv: 'Mr. Daniel P. Abellana', founded: 2026, members: 27, fb: 'facebook.com/cff.ustp', mission: 'To build a caring community of students grounded in faith, service and fellowship.', projects: [['Welcome Fellowship Night', 'September 2026', 'Student Lounge', '45 students'], ['Campus Prayer Week', 'October 2026', 'Various rooms', '120 attendees']] },
  { acr: 'SCITC', name: 'Student Council of Information Technology and Computing', type: 'Academic', college: 'College of Information Technology and Computing', pres: 'Ana Villanueva', vp: 'Joear Berdon', sec: 'Lady Maxine Sarsalijo', tres: 'Laster Apurado', aud: 'Tres Reyes', adv: 'Dr. Cecilia T. Ombao', founded: 2016, members: 1800, fb: 'facebook.com/scitcustp', mission: 'To represent, serve and protect the rights and welfare of every IT and Computing student.', projects: [['Trailblazing Leaders Camp', 'July 2026', 'USTP Claveria', '45 student leaders'], ['Constitutional Convention 2026', 'November 2026', 'CITC AVR', '60 delegates']] },
  { acr: 'GDGoC', name: 'Google Developer Groups on Campus USTP', type: 'Academic', college: 'College of Information Technology and Computing', pres: 'Mark Gonzales', vp: 'Erwin Yarra', sec: 'Imroz Khan', tres: 'Febron Sedoriosa', aud: 'Ismael Zarate', adv: 'Engr. Paolo R. Lagura', founded: 2019, members: 320, fb: 'facebook.com/dscustp', mission: 'To help student developers learn Google technologies and build solutions for their community.', projects: [['Google IT: Tech Talks series', 'August to November 2026', 'Online and CITC AVR', '6 sessions'], ['GDGOC USTP website launch', 'November 2026', 'Online', 'gdgustp.com']] },
]

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
const kv = (rows) => `<table class="kv">${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>`
const grid = (head, rows) => `<table class="grid"><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`
const sign = (people) => `<div class="sign">${people.map(([n, r]) => `<div><div class="line">${esc(n)}</div><div class="role">${esc(r)}</div></div>`).join('')}</div>`
const p = (...t) => t.map((x) => `<p>${esc(x)}</p>`).join('')
const h = (t) => `<h3>${esc(t)}</h3>`
const peso = (n) => '₱' + n.toLocaleString('en-PH', { minimumFractionDigits: 2 })

// One builder per requirement: [document code or '', title, body html]
const DOCS = {
  'Application for Accreditation/Re-accreditation (FM-USTP-OSA-02)': (o) => ['FM-USTP-OSA-02', 'APPLICATION FOR ACCREDITATION / RE-ACCREDITATION',
    kv([['Name of Organization', o.name], ['Acronym', o.acr], ['Type of Organization', o.type], ['College / Unit', o.college], ['Application for', o.founded === 2026 ? 'New accreditation' : 'Re-accreditation'], ['School Year', AY], ['Number of Members', o.members], ['Official Page', o.fb]])
    + p(`We, the officers of the ${o.name}, respectfully apply for ${o.founded === 2026 ? 'accreditation' : 're-accreditation'} as a recognized student organization of the University for ${AY}. We commit to abide by the University's policies and the Student Handbook.`)
    + sign([[o.pres, 'President'], [o.adv, 'Adviser / Moderator']])],
  'Organizational Profile (FM-USTP-OSA-03)': (o) => ['FM-USTP-OSA-03', 'ORGANIZATIONAL PROFILE',
    kv([['Name of Organization', o.name], ['Year Founded', o.founded], ['Type', o.type], ['Adviser / Moderator', o.adv], ['Members', o.members]])
    + h('Mission') + p(o.mission) + h('Officers') + grid(['Position', 'Name'], [['President', o.pres], ['Vice President', o.vp], ['Secretary', o.sec], ['Treasurer', o.tres], ['Auditor', o.aud]])
    + sign([[o.sec, 'Secretary'], [o.pres, 'President']])],
  'Accomplishment Report (FM-USTP-OSA-04)': (o) => ['FM-USTP-OSA-04', 'ACCOMPLISHMENT REPORT',
    p(`Organization: ${o.name}`, `Covered period: A.Y. 2025-2026`) + grid(['Activity', 'Date', 'Venue', 'Participants / Output'], o.projects)
    + sign([[o.pres, 'President'], [o.adv, 'Adviser / Moderator']])],
  'CBL': (o) => ['', 'CONSTITUTION AND BY-LAWS',
    h('Article I. Name') + p(`This organization shall be known as the ${o.name} (${o.acr}).`)
    + h('Article II. Mission') + p(o.mission)
    + h('Article III. Membership') + p('Membership is open to all bona fide students of USTP Cagayan de Oro who accept this Constitution and pay the membership fee set by the Executive Board.')
    + h('Article IV. Officers') + p('The officers are the President, Vice President, Secretary, Treasurer and Auditor, elected each school year by the general membership.')
    + h('Article V. Amendments') + p('Amendments need a two-thirds vote of the members present at a general assembly called for the purpose, and the approval of the Office of Student Affairs.')
    + sign([[o.pres, 'President'], [o.sec, 'Secretary']])],
  'List of Officers, Members, and Adviser/s': (o) => ['', 'LIST OF OFFICERS, MEMBERS AND ADVISER/S',
    p(`${o.name}, ${AY}`) + grid(['#', 'Name', 'Position', 'Course / Year'], [[1, o.pres, 'President', 'BSCS 3'], [2, o.vp, 'Vice President', 'BSIT 3'], [3, o.sec, 'Secretary', 'BSCS 2'], [4, o.tres, 'Treasurer', 'BSIT 2'], [5, o.aud, 'Auditor', 'BSCS 2'], [6, 'Members (see attached roster)', `${o.members - 5} members`, '']])
    + p(`Adviser / Moderator: ${o.adv}`) + sign([[o.sec, 'Secretary'], [o.adv, 'Adviser / Moderator']])],
  'Personal Data Sheets of Officers with 2x2 pictures': (o) => ['', 'PERSONAL DATA SHEETS OF OFFICERS',
    [[o.pres, 'President'], [o.vp, 'Vice President'], [o.tres, 'Treasurer']].map(([n, r]) => `<div class="pds"><div class="photo">2x2<br>photo</div>${kv([['Name', n], ['Position', r], ['Course / Year', 'BSCS 3'], ['Address', 'Cagayan de Oro City'], ['Contact', '09XX XXX XXXX (sample)']])}</div>`).join('')],
  'Photocopy of Passbook (COOP/Bank)': (o) => ['', 'PHOTOCOPY OF PASSBOOK',
    `<div class="passbook"><b>USTP Multi-Purpose Cooperative</b><br>Savings Account Passbook<br><br>${kv([['Account Name', o.name], ['Account No.', 'XXXX-XXXX-0000 (sample)'], ['Signatories', `${o.pres} / ${o.tres}`]])}${grid(['Date', 'Particulars', 'Deposit', 'Balance'], [['08/15/2026', 'Membership fees', peso(4800), peso(12350)], ['10/02/2026', 'Hackathon sponsorship', peso(10000), peso(22350)], ['11/20/2026', 'Withdrawal: workshop', '', peso(18900)]])}</div>`],
  "Moderator's Report": (o) => ['', "MODERATOR'S REPORT",
    p(`I have guided the ${o.name} throughout A.Y. 2025-2026. The officers held regular meetings, submitted activity requests on time and kept proper records of their funds.`, `Activities supervised: ${o.projects.map((x) => x[0]).join('; ')}.`, 'I recommend the organization for re-accreditation.') + sign([[o.adv, 'Adviser / Moderator']])],
  "President's Report": (o) => ['', "PRESIDENT'S REPORT",
    p(`On behalf of the ${o.name}, I report our work for A.Y. 2025-2026. We grew to ${o.members} members and completed ${o.projects.length} major activities.`, 'Our focus for the coming year is to widen participation, strengthen partnerships with other organizations, and improve our financial records.') + grid(['Activity', 'Date', 'Outcome'], o.projects.map((x) => [x[0], x[1], x[3]])) + sign([[o.pres, 'President']])],
  'Financial Statement Audited by the auditors': (o) => ['', 'AUDITED FINANCIAL STATEMENT',
    p(`${o.name}, for the period ending June 30, 2026`) + grid(['Particulars', 'Amount'], [['Beginning balance', peso(7550)], ['Membership fees', peso(9600)], ['Sponsorships', peso(15000)], ['Total receipts', peso(32150)], ['Less: Activity expenses', peso(-13250)], ['Ending balance', peso(18900)]])
    + p('We have examined the books and supporting receipts. The statement presents fairly the financial position of the organization.') + sign([[o.aud, 'Auditor'], [o.tres, 'Treasurer']])],
  'Work and Financial Plan (FM-USTP-OSA-14)': (o) => ['FM-USTP-OSA-14', 'ANNUAL WORK AND FINANCIAL PLAN',
    p(`${o.name}, ${AY}`) + grid(['Activity', 'Target Date', 'Budget', 'Source of Funds'], [['General Assembly', 'August 2026', peso(3000), 'Membership fees'], ...o.projects.slice(0, 2).map((x) => [x[0], x[1], peso(7500), 'Sponsorship']), ['Year-end Recognition', 'May 2027', peso(5000), 'Org funds']])
    + sign([[o.tres, 'Treasurer'], [o.pres, 'President'], [o.adv, 'Adviser / Moderator']])],
  'Report on trainings for the "Dark Green Project"': (o) => ['', 'DARK GREEN PROJECT: TRAINING REPORT',
    kv([['Organization', o.name], ['Training', 'Campus Tree Planting and Waste Segregation Orientation'], ['Date', 'September 20, 2026'], ['Venue', 'USTP Eco Park'], ['Participants', '35 members']])
    + p('Members planted 40 native seedlings and attended a talk on proper waste segregation. Photos and attendance sheets are attached.') + sign([[o.pres, 'President']])],
  'Evaluation of moderator, officers, and the organization': (o) => ['', 'EVALUATION OF MODERATOR, OFFICERS AND THE ORGANIZATION',
    grid(['Evaluated', 'Criteria', 'Rating (1-5)'], [[o.adv, 'Guidance and availability', '4.7'], ['Officers', 'Leadership and communication', '4.5'], ['Organization', 'Activities and member engagement', '4.6']]) + p('Based on 42 member responses collected through an online survey.') + sign([[o.sec, 'Secretary']])],
  'Letter of acceptance of the moderator': (o) => ['', 'LETTER OF ACCEPTANCE OF THE MODERATOR',
    p('The Director', 'Office of Student Affairs', 'USTP Cagayan de Oro', '', 'Dear Director:', `I accept the invitation to serve as Adviser / Moderator of the ${o.name} for ${AY}. I will guide the officers in their activities and make sure they follow University policies.`, 'Respectfully yours,') + sign([[o.adv, 'Adviser / Moderator']])],
  'Concept Paper': (o) => ['', 'CONCEPT PAPER',
    h('Background') + p(`Students at USTP Cagayan de Oro have asked for a group that offers ${o.type.toLowerCase()} activities and a supportive community. The ${o.name} answers that need.`) + h('Objectives') + p(o.mission) + h('Planned Activities') + grid(['Activity', 'Target Date'], o.projects.map((x) => [x[0], x[1]])) + sign([[o.pres, 'Proponent'], [o.adv, 'Adviser / Moderator']])],
  'Application Letter': (o) => ['', 'APPLICATION LETTER',
    p('The Director', 'Office of Student Affairs', 'USTP Cagayan de Oro', '', 'Dear Director:', `We respectfully apply for the accreditation of the ${o.name} as a student organization for ${AY}. Attached are our requirements for your review.`, 'Thank you for your consideration.', 'Respectfully yours,') + sign([[o.pres, 'President'], [o.adv, 'Adviser / Moderator']])],
}
DOCS['Letter of Acceptance of the moderator'] = DOCS['Letter of acceptance of the moderator']

const page = (o, code, title, body) => `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: A4; margin: 18mm 18mm 20mm }
body { font: 11pt/1.45 'Times New Roman', serif; color: #111 }
.head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1b1b5e; padding-bottom: 8px }
.uni b { font: bold 12.5pt Arial, sans-serif; color: #1b1b5e } .uni div { font: 8.5pt Arial, sans-serif; color: #444 }
.code { border-collapse: collapse; font: 8pt Arial, sans-serif } .code td { border: 1px solid #555; padding: 2px 6px; text-align: center }
h2 { font: bold 13pt Arial, sans-serif; text-align: center; margin: 18px 0 4px } .sub { text-align: center; font: 9.5pt Arial, sans-serif; color: #444; margin-bottom: 14px }
h3 { font: bold 10.5pt Arial, sans-serif; margin: 14px 0 4px; text-transform: uppercase }
table.kv, table.grid { width: 100%; border-collapse: collapse; margin: 8px 0 } .kv th { text-align: left; width: 36%; font-weight: bold }
.kv th, .kv td, .grid th, .grid td { border: 1px solid #777; padding: 4px 7px; vertical-align: top } .grid th { background: #e9e9f2 }
.sign { display: flex; flex-wrap: wrap; gap: 28px 48px; margin-top: 34px } .sign > div { min-width: 200px } .line { border-top: 1px solid #111; padding-top: 3px; font-weight: bold; text-align: center } .role { text-align: center; font-style: italic }
.pds { display: flex; gap: 14px; align-items: flex-start; margin-bottom: 10px } .photo { width: 2in; height: 2in; border: 1px dashed #777; flex: none; display: flex; align-items: center; justify-content: center; text-align: center; color: #888; font: 9pt Arial }
.passbook { border: 1px solid #555; padding: 12px; background: #f6f6f2 }
.mark { position: fixed; bottom: -12mm; left: 0; right: 0; text-align: center; font: bold 8pt Arial, sans-serif; color: #b00; letter-spacing: 1px }
</style></head><body>
<div class="head"><div class="uni"><b>UNIVERSITY OF SCIENCE AND TECHNOLOGY<br>OF SOUTHERN PHILIPPINES</b><div>Alubijid | Cagayan de Oro | Claveria | Jasaan | Oroquieta | Panaon</div><div>Office of Student Affairs</div></div>
${code ? `<table class="code"><tr><td colspan="3">Document Code No.</td></tr><tr><td colspan="3"><b>${code}</b></td></tr><tr><td>Rev. No.</td><td>Effective Date</td><td>Page No.</td></tr><tr><td>00</td><td>10.01.21</td><td>1 of 1</td></tr></table>` : ''}</div>
<h2>${esc(title)}</h2><div class="sub">${esc(o.name)} (${esc(o.acr)}) · ${AY}</div>
${body}
</body></html>`

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
;(async () => {
  const b = await pp.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' })
  const pg = await b.newPage(); let n = 0
  for (const o of ORGS) {
    fs.mkdirSync(path.join(OUT, o.acr), { recursive: true })
    for (const [req, make] of Object.entries(DOCS)) {
      if (req === 'Letter of Acceptance of the moderator') continue // same document as the lower-case name
      const [code, title, body] = make(o)
      await pg.setContent(page(o, code, title, body), { waitUntil: 'load' })
      await pg.pdf({ path: path.join(OUT, o.acr, slug(req) + '.pdf'), format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="width:100%;text-align:center;font:bold 8px Arial;color:#b00;letter-spacing:1px">SAMPLE DOCUMENT FOR PORTAL DEMO ONLY · NOT AN OFFICIAL RECORD</div>' })
      n++
    }
  }
  console.log('pdfs', n); await b.close()
})()
