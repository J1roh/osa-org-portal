// Permission catalog shared by the server and the web app.
// Each action needs view on its section (spec 6.1 / 6.2).

// Social links an org can show on its public page, in display order
export const SOCIALS = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['x', 'X'], ['linkedin', 'LinkedIn'], ['website', 'Website']]

export const ORG_PERMS = {
  views: {
    files: 'Requirement files and their status',
    activities: 'Activity requests and approval progress',
    members: 'Member list, Personal Data Sheets and Organization Chart',
    announcements: 'OSA notices',
    logs: 'Change logs',
    posts: 'Posts on the organization page',
  },
  actions: {
    files_submit: { label: 'Submit / edit requirement files', view: 'files' },
    activities_manage: { label: 'Create / edit activity requests', view: 'activities' },
    members_manage: { label: 'Manage members (add, remove, edit Personal Data Sheet)', view: 'members' },
    roles_assign: { label: 'Create roles and assign them to members', view: 'members' },
    profile_edit: { label: 'Edit org profile and Organization Chart', view: 'members' },
    posts_write: { label: 'Write, edit, pin and delete posts; remove comments on them', view: 'posts' },
    speak_as_org: { label: 'Comment and react as the organization page (otherwise as themselves)', view: 'posts' },
  },
}

export const ADMIN_PERMS = {
  views: {
    org_files: 'Files submitted by organizations',
    activities: 'Activity requests',
    orgs: 'Organizations list',
    pds: 'Members\' Personal Data Sheets, student IDs and emails',
    staff: 'Staff list and roles',
    announcements: 'Notices to organizations',
    settings: 'Templates, venues and routing',
    posts: 'Organization posts',
    logs: 'Change logs',
    help: 'Help center articles',
  },
  actions: {
    files_review: { label: 'Review files and set status', view: 'org_files' },
    activities_route: { label: 'Endorse / approve activities (per routing step)', view: 'activities' },
    orgs_manage: { label: 'Create / disable organization accounts', view: 'orgs' },
    staff_manage: { label: 'Create / disable admin accounts', view: 'staff' },
    roles_assign: { label: 'Create roles and assign them to admins', view: 'staff' },
    announcements_post: { label: 'Send notices and post in the feed as OSA', view: 'announcements' },
    settings_edit: { label: 'Edit template papers, venues, routing procedures', view: 'settings' },
    posts_moderate: { label: 'Hide organization posts and remove comments that break the rules', view: 'posts' },
    help_edit: { label: 'Add, edit and delete help center articles', view: 'help' },
  },
}

export const allPerms = (cat) => [
  ...Object.keys(cat.views).map((k) => `view.${k}`),
  ...Object.keys(cat.actions).map((k) => `act.${k}`),
]

// Drop unknown keys and any action whose section view is off.
export function cleanPerms(cat, perms) {
  const set = new Set((perms || []).filter((p) => allPerms(cat).includes(p)))
  for (const [k, a] of Object.entries(cat.actions)) if (!set.has(`view.${a.view}`)) set.delete(`act.${k}`)
  return [...set]
}

export const STATUS_LABEL = { to_review: 'To Review', to_revise: 'To Revise', approved: 'Approved' }
