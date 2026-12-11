import config from '@payload-config'
import type { Metadata } from 'next'
import { getPayload } from 'payload'
import React from 'react'

import { Today } from './today'

// everything shown comes from payload; a field left empty is simply not shown
const getManPage = async () => {
  const payload = await getPayload({ config })
  return payload.findGlobal({ slug: 'man-page' })
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// man pages print the command in bold wherever it is mentioned
const mentions = (text: string, command: string) => {
  if (!command) return text
  return text
    .split(new RegExp(`(\\b${escapeRegExp(command)}\\b)`, 'g'))
    .map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))
}

// synopsis conventions: flags in bold, arguments underlined, brackets and ... as they are
const synopsis = (text: string) =>
  text
    .split(/(\s+|[[\]{}|]|\.\.\.)/)
    .filter(Boolean)
    .map((token, i) => {
      if (/^--?\w/.test(token)) return <b key={i}>{token}</b>
      if (/^\w/.test(token)) return <u key={i}>{token}</u>
      return token
    })

// blank lines separate paragraphs; single line breaks are kept
const paragraphs = (text: string, command: string) =>
  text
    .trim()
    .split(/\n\s*\n/)
    .map((para, i) => (
      <p key={i}>
        {para.split('\n').map((line, j) => (
          <React.Fragment key={j}>
            {j > 0 && <br />}
            {mentions(line, command)}
          </React.Fragment>
        ))}
      </p>
    ))

export async function generateMetadata(): Promise<Metadata> {
  const man = await getManPage()
  return {
    title: man.command ? `${man.command}(1)` : undefined,
    description: man.command && man.summary ? `${man.command} – ${man.summary}` : undefined,
  }
}

export default async function Page() {
  const man = await getManPage()
  const command = man.command ?? ''
  const title = command ? `${command.toUpperCase()}(1)` : ''

  return (
    <div className="screen">
      <div id="man" className="man">
        <div className="bar">
          <span>{title}</span>
          <span className="dim">General Commands Manual</span>
          <span>{title}</span>
        </div>

        {command && man.summary ? (
          <section>
            <h2>NAME</h2>
            <p>
              <b>{command}</b> – {man.summary}
            </p>
          </section>
        ) : null}

        {man.synopsis ? (
          <section>
            <h2>SYNOPSIS</h2>
            <p>
              <b>{command}</b> {synopsis(man.synopsis)}
            </p>
          </section>
        ) : null}

        {man.description ? (
          <section>
            <h2>DESCRIPTION</h2>
            {paragraphs(man.description, command)}
          </section>
        ) : null}

        {man.sections?.map((section, i) => (
          <section key={section.id ?? i}>
            <h2>{section.heading.toUpperCase()}</h2>
            {paragraphs(section.body, command)}
          </section>
        ))}

        {man.seeAlso?.length ? (
          <section>
            <h2>SEE ALSO</h2>
            <p>
              {man.seeAlso.map((link, i) => (
                <React.Fragment key={i}>
                  {i > 0 && ', '}
                  <a href={link.url}>{link.label}</a>
                </React.Fragment>
              ))}
            </p>
          </section>
        ) : null}

        <div className="bar">
          <span>{man.location}</span>
          <Today />
          <span>{title}</span>
        </div>
      </div>
    </div>
  )
}
