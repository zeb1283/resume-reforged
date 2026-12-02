// Resume Reforged — v1 resume template.
//
// Resume data arrives as JSON through sys.inputs.resume (see lib/render).
// User text is only ever placed as string *values* from the decoded JSON,
// never spliced into Typst source, so it cannot inject markup or code.

#let resume = json(bytes(sys.inputs.resume))
#let basics = resume.basics

#let serif = "Source Serif 4"
#let sans = "Source Sans 3"
#let muted = luma(90)

// meta.style.density (default 1) scales every font size and the margins
// together: < 1 compresses to fit one page, > 1 loosens. At 1 every term below
// is unchanged, so a resume with no style block renders identically
// (page-count fixtures). All in-entry spacing is in `em`, so it tracks the
// scaled sizes for free. Never add a fixed pt size — use one of these.
#let density = resume.at("meta", default: (:)).at("style", default: (:)).at("density", default: 1.0)

#let body-size = 10.5pt * density
// Education/project details, the summary, and the contact line read at body size.
#let detail-size = body-size
#let label-size = 11pt * density
#let section-size = 11pt * density
#let title-size = 12pt * density
#let name-size = 19pt * density

#set page(paper: "us-letter", margin: (x: 0.6in * density, y: 0.55in * density))
#set text(font: sans, size: body-size)
// Tight within-bullet line spacing so wrapped (2-line) bullets read as a unit.
#set par(leading: 0.42em)
// Tight bullet-to-bullet spacing within an entry.
#set list(tight: true, indent: 0.5em, body-indent: 0.5em, spacing: 0.42em)

// Prominent entry headings (job role, project name, school).
#let title-text(body) = text(weight: "bold", size: title-size, body)

#let date-range(item) = {
  let start = item.at("start", default: none)
  let end = item.at("end", default: none)
  if start == none and end == none { none } //
  else if start == none { [#end] } //
  else if end == none { [#start -- Present] } //
  else { [#start -- #end] }
}

#let section(title, body) = {
  v(1.05em, weak: true)
  text(font: serif, weight: "semibold", size: section-size, tracking: 0.07em, upper(title))
  // Pull the rule up close under the section title.
  v(-0.78em)
  line(length: 100%, stroke: 0.5pt + luma(150))
  v(0.1em)
  body
}

// `details` are compact, non-bullet lines (e.g. a project description or an
// education entry's honors/coursework) rendered between the heading and bullets.
#let entry(main, aside, details: (), bullets: ()) = {
  v(0.8em, weak: true)
  if aside == none { main } else {
    grid(
      columns: (1fr, auto),
      column-gutter: 1em,
      main,
      align(top + right, text(size: body-size, fill: muted, aside)),
    )
  }
  if details.len() > 0 {
    v(0.42em, weak: true)
    text(size: detail-size, details.join(linebreak()))
  }
  if bullets.len() > 0 {
    v(0.45em, weak: true)
    list(..bullets.map(b => [#b.text]))
  }
}

// ----- Header -----

#align(center, {
  text(font: serif, size: name-size, weight: "bold", basics.name)
  if "label" in basics {
    v(0.45em, weak: true)
    text(size: label-size, fill: muted, basics.label)
  }
  let parts = ()
  if "clearance" in basics { parts.push([#basics.clearance]) }
  if "citizenship" in basics { parts.push([#basics.citizenship]) }
  if "location" in basics { parts.push([#basics.location]) }
  if "email" in basics { parts.push(link("mailto:" + basics.email)[#basics.email]) }
  if "phone" in basics { parts.push([#basics.phone]) }
  for l in basics.at("links", default: ()) { parts.push(link(l.url)[#l.label]) }
  if parts.len() > 0 {
    v(0.5em, weak: true)
    text(size: detail-size, parts.join([#h(0.45em)·#h(0.45em)]))
  }
})

// Tailored 2-3 line summary, directly under the header.
#if "summary" in resume {
  v(0.55em, weak: true)
  text(size: detail-size, resume.summary)
}

// ----- Sections -----

// A work entry renders its org once. A single-position org collapses to the
// classic one-line heading; multiple positions stack under the org heading,
// each role with its own dates and bullets.
#if resume.work.len() > 0 {
  section("Experience", {
    for e in resume.work {
      let positions = e.positions
      if positions.len() == 1 {
        let p = positions.first()
        entry(
          [#title-text[#p.role], #e.org#if "location" in e [ · #e.location]],
          date-range(p),
          bullets: p.bullets,
        )
      } else {
        entry([#title-text[#e.org]#if "location" in e [ · #e.location]], none)
        for p in positions {
          v(0.45em, weak: true)
          grid(
            columns: (1fr, auto),
            column-gutter: 1em,
            [#text(weight: "semibold")[#p.role]],
            align(top + right, text(size: body-size, fill: muted, date-range(p))),
          )
          if p.bullets.len() > 0 {
            v(0.45em, weak: true)
            list(..p.bullets.map(b => [#b.text]))
          }
        }
      }
    }
  })
}

#if resume.projects.len() > 0 {
  section("Projects", {
    for p in resume.projects {
      let name = if "url" in p { link(p.url, title-text[#p.name]) } //
        else { title-text[#p.name] }
      entry(
        name,
        date-range(p),
        // Description renders on its own line, not inline with the title.
        details: if "description" in p { ([#emph(p.description)],) } else { () },
        bullets: p.bullets,
      )
    }
  })
}

#if resume.education.len() > 0 {
  section("Education", {
    for e in resume.education {
      let details = ()
      if "gpa" in e { details.push([#text(weight: "semibold")[GPA:] #e.gpa]) }
      if e.at("honors", default: ()).len() > 0 {
        details.push([#text(weight: "semibold")[Honors:] #e.honors.join(", ")])
      }
      if e.at("coursework", default: ()).len() > 0 {
        details.push([#text(weight: "semibold")[Relevant Coursework:] #e.coursework.join(", ")])
      }
      if e.at("activities", default: ()).len() > 0 {
        details.push([#text(weight: "semibold")[Activities:] #e.activities.join(", ")])
      }
      entry(
        [#title-text[#e.school]#if "degree" in e [, #e.degree]#if "location" in e [ · #e.location]],
        date-range(e),
        details: details,
      )
    }
  })
}

#if resume.skills.len() > 0 {
  section("Skills", {
    for g in resume.skills {
      v(0.35em, weak: true)
      [#text(weight: "semibold")[#g.name:] #g.keywords.join(", ")]
      parbreak()
    }
  })
}

#if resume.extras.len() > 0 {
  section("Additional Experience", {
    for x in resume.extras {
      entry(
        [#text(weight: "semibold")[#x.title]],
        x.at("date", default: none),
        bullets: x.bullets,
      )
    }
  })
}
