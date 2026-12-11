import type { GlobalConfig } from 'payload'
import { revalidatePath } from 'next/cache'

export const ManPage: GlobalConfig = {
  slug: 'man-page',
  label: 'Man page',
  admin: {
    description: 'Everything on ryanl.au. Plain text: the page formats it like a real man page.',
  },
  access: {
    read: () => true,
  },
  fields: [
    {
      name: 'command',
      type: 'text',
      required: true,
      admin: {
        description:
          'The command name. Bold wherever it appears; upper-cased in the header, as in LS(1).',
      },
    },
    {
      name: 'summary',
      label: 'NAME',
      type: 'text',
      required: true,
      admin: {
        description: 'One line, shown after the command, as in "ls – list directory contents".',
      },
    },
    {
      name: 'synopsis',
      label: 'SYNOPSIS',
      type: 'text',
      admin: {
        description:
          'Shown after the command. --flags are bold, other words are underlined as arguments.',
      },
    },
    {
      name: 'description',
      label: 'DESCRIPTION',
      type: 'textarea',
      required: true,
      admin: { description: 'Blank line between paragraphs.' },
    },
    {
      name: 'sections',
      label: 'More sections',
      type: 'array',
      admin: {
        description: 'Optional extra sections after DESCRIPTION, e.g. EXPERIENCE or HISTORY.',
      },
      fields: [
        {
          name: 'heading',
          type: 'text',
          required: true,
          admin: { description: 'Upper-cased on the page.' },
        },
        { name: 'body', type: 'textarea', required: true },
      ],
    },
    {
      name: 'seeAlso',
      label: 'SEE ALSO',
      type: 'array',
      fields: [
        { name: 'label', type: 'text', required: true, admin: { description: 'e.g. github(1)' } },
        { name: 'url', type: 'text', required: true },
      ],
    },
    {
      name: 'location',
      type: 'text',
      admin: {
        description: 'Bottom-left of the page.',
      },
    },
  ],
  hooks: {
    afterChange: [
      () => {
        // show the new text right away instead of waiting for the next deploy
        try {
          revalidatePath('/')
        } catch {
          // not running inside next (e.g. a script); nothing to revalidate
        }
      },
    ],
  },
}
