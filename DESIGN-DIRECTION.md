# Front-end design direction

Based on the Figma inspo board (4 references), mapped onto the OSA branding guide (navy #1A1851, gold #FCB316, flat surfaces, no gradients).

## 1. Header (ref: mckp.live / "Tekt")
- Full-bleed campus photo hero, text set directly on the image.
- Navigation as boxed segments: light panels joined by thin 1px dividers, logo in its own wider box on the left.
- A numbered step card sits over the photo ("04 Building Approvals" style). Use it for the OSA process: "01 Submit requirements → 04 Accomplishment report", auto-cycling (GSAP).

## 2. Content (ref: arianetworks.com)
- Dark band (navy/ink) with a 3-column row of image cards.
- Small label + arrow above each card (title, one-line caption).
- Hover: the hovered card stays in color, the others turn grayscale (Motion).
- Use for: Active / Upcoming events and the accredited-org directory.

## 3. Content architecture (ref: contentarchitecture.dev / "Quinn")
- Duotone aerial image (navy + gold) with thin rounded line-grid overlay.
- Small notched tag at the image's bottom-left ("Office of Student Affairs").
- Large editorial heading on a warm off-white band, split layout: heading left, short text + gold CTA with arrow right.
- Use for: landing hero / intro section and sign-in side panel.

## 4. Workflow / dashboard (ref: "Mate" orders dashboard)
- Dark slim sidebar with search, grouped nav, notification count badges, user at the bottom.
- Main table: filter chips row (Type, Status, Date, All filters), checkbox rows, initials avatars, status with icon (✓ Approved, ✕ Rejected), "…" row menu.
- Right rail: summary gauge (e.g. accreditation progress), status breakdown bar, key numbers grid.
- Row detail opens as a floating popover card with tabs (Details / Documents / History).
- Bulk-action bar floats at the bottom when rows are selected (Review, Export, Print).
- Use for: both Admin and Organization dashboards (files, activities, members).

## What changes from the current build
- Landing: replace the plain navy header with sections 1 + 3, events/orgs with section 2. Announcements stay first under the hero.
- Dashboards: add filter chips, initials avatars, right-rail stats, row popover and bulk bar (section 4). Sidebar and tables already close.
