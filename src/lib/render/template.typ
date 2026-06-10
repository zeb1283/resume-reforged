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

#set page(paper: "us-letter", margin: (x: 0.6in, y: 0.55in))
#set text(font: sans, size: 10pt)
#set par(leading: 0.5em)
#set list(tight: true, indent: 0.5em, body-indent: 0.5em, spacing: 0.45em)

#let date-range(item) = {
  let start = item.at("start", default: none)
  let end = item.at("end", default: none)
  if start == none and end == none { none } //
  else if start == none { [#end] } //
  else if end == none { [#start -- Present] } //
  else { [#start -- #end] }
}

#let section(title, body) = {
  v(0.8em, weak: true)
  text(font: serif, weight: "semibold", size: 10.5pt, tracking: 0.07em, upper(title))
  v(-0.6em)
  line(length: 100%, stroke: 0.5pt + luma(150))
  v(0.1em)
  body
}

#let entry(main, aside, bullets: ()) = {
  v(0.5em, weak: true)
  if aside == none { main } else {
    grid(
      columns: (1fr, auto),
      column-gutter: 1em,
      main,
      align(top + right, text(size: 9pt, fill: muted, aside)),
    )
  }
  if bullets.len() > 0 {
    v(0.3em, weak: true)
    list(..bullets.map(b => [#b.text]))
  }
}

// ----- Header -----

#align(center, {
  text(font: serif, size: 19pt, weight: "bold", basics.name)
  if "label" in basics {
    v(0.45em, weak: true)
    text(size: 10.5pt, fill: muted, basics.label)
  }
  let parts = ()
  if "location" in basics { parts.push([#basics.location]) }
  if "email" in basics { parts.push(link("mailto:" + basics.email)[#basics.email]) }
  if "phone" in basics { parts.push([#basics.phone]) }
  for l in basics.at("links", default: ()) { parts.push(link(l.url)[#l.label]) }
  if parts.len() > 0 {
    v(0.5em, weak: true)
    text(size: 9.5pt, parts.join([#h(0.45em)·#h(0.45em)]))
  }
})

// ----- Sections -----

#if resume.work.len() > 0 {
  section("Experience", {
    for e in resume.work {
      entry(
        [#text(weight: "semibold")[#e.role], #e.org#if "location" in e [ · #e.location]],
        date-range(e),
        bullets: e.bullets,
      )
    }
  })
}

#if resume.projects.len() > 0 {
  section("Projects", {
    for p in resume.projects {
      let title = if "url" in p { link(p.url, text(weight: "semibold", p.name)) } //
        else { text(weight: "semibold", p.name) }
      entry(
        if "description" in p { [#title --- #p.description] } else { [#title] },
        none,
        bullets: p.bullets,
      )
    }
  })
}

#if resume.education.len() > 0 {
  section("Education", {
    for e in resume.education {
      entry(
        [#text(weight: "semibold")[#e.school]#if "degree" in e [, #e.degree]#if "location" in e [ · #e.location]],
        date-range(e),
        bullets: e.bullets,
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
  section("Additional", {
    for x in resume.extras {
      entry(
        [#text(weight: "semibold")[#x.title]],
        x.at("date", default: none),
        bullets: x.bullets,
      )
    }
  })
}
