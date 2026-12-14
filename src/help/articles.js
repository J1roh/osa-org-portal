// Help center topics. The articles themselves live in the help_article table (staff edit them in
// Admin > Help center); an article's `widget` adds one of the live blocks below after its text.

export const ACCOUNT_PATHS = [
  {
    who: 'OSA admin or staff',
    how: 'Created only by an existing OSA admin. The first admin comes with the portal setup. OSA accounts carry the OSA badge everywhere they post, comment or moderate.',
    contact: 'An OSA admin at the Office of Student Affairs.',
    prepare: 'Your name, work email and your unit or role.',
  },
  {
    who: 'Organization leader (president)',
    how: 'Given when OSA registers or approves your organization. The president receives a username and a one-time link to set a password.',
    contact: 'The Office of Student Affairs, when you submit your accreditation papers.',
    prepare: 'The complete accreditation requirements.', link: ['/help/organizations/register', 'How to register an organization'],
  },
  {
    who: 'Organization member',
    how: 'Created by your organization leader and linked to your personal data sheet.',
    contact: 'Your organization president or an officer who manages members.',
    prepare: 'Your full name, student ID and your filled-in personal data sheet.',
  },
]

export const SECTIONS = [
  { slug: 'accounts', title: 'Accounts and sign in', blurb: 'Getting an account, setting your password and signing in.' },
  { slug: 'osa-staff', title: 'OSA staff and badges', blurb: 'How to recognize OSA staff and moderators.' },
  { slug: 'organizations', title: 'Organizations', blurb: 'Registering an organization and following the ones you like.' },
  { slug: 'posts', title: 'Posts and moderation', blurb: 'Reporting posts, held posts, removals and appeals.' },
  { slug: 'policies', title: 'Policies', blurb: 'How the portal handles your information.' },
  { slug: 'contact', title: 'Contact OSA', blurb: 'Where to find the Office of Student Affairs.' },
]
export const findSection = (s) => SECTIONS.find((x) => x.slug === s)
export const WIDGETS = [['', 'None'], ['paths', 'Account paths'], ['map', 'OSA office map'], ['requirements', 'Accreditation checklist and forms']]

// Old standalone pages now live in the help center; the server 301s these and the app redirects them.
export const MOVED = { '/privacy': '/help/policies/privacy', '/how-to-create-organization': '/help/organizations/register' }
