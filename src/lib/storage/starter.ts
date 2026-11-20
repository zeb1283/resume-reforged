/**
 * Returned by getSourceYaml() when source.yaml doesn't exist yet, so the
 * editor opens with a valid, commented skeleton instead of a blank page.
 * Not written to disk until the first save (M2b).
 */
export const STARTER_SOURCE_YAML = `# Source material: everything you have ever done.
# Tailored resumes only ever select from here, so keep it exhaustive.
# Sections: basics, summary, education, work, projects, skills, extras.
# Every bullet needs a unique lowercase-slug id — tailored resumes
# reference it as provenance.

basics:
  name: Your Name
  label: Your Title
  email: you@example.com
  location: City, ST
  # Optional, printed as written on the contact line:
  # clearance: Active TS/SCI
  # citizenship: U.S. Citizen
  links:
    - label: GitHub
      url: https://github.com/you

work:
  - org: Example Corp
    positions: # one org, one or more roles (promotions stack here)
      - role: Software Engineer
        start: 2023-01 # free-form; pick one date format per section (e.g. 2023-01 or Jan 2023) and quote bare years ("2023")
        bullets:
          - id: example-corp-first-win
            text: Describe one concrete accomplishment with a measurable result.
            skills: [typescript]

skills:
  - name: Languages
    keywords: [TypeScript]
`;
