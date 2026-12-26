// @vitest-environment happy-dom
// Hupomnemata's reading floor (OpenSpec hupo-floor).
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { DOMParser, DOMSerializer } from 'prosemirror-model'
import { describe, expect, it } from 'vitest'
import { schema } from '../lib/richtextEditor'
import { PhoneTaskView } from '../phone/screens/PhoneTaskView'
import { render } from '../ui/test-utils'

const noop = () => {}
// Read from disk: the test config loads only index.css and stubs other stylesheets.
const sheet = (name: string) => readFileSync(path.resolve(process.cwd(), 'src/brand', name), 'utf8')

describe('the floor', () => {
  it('holds the phone type steps, and the app loads it', () => {
    const floor = sheet('floor.css')
    const px = (token: string) => Number(new RegExp(`--ot-text-${token}: ([\\d.]+)rem !important`).exec(floor)?.[1]) * 16
    expect([px('hint'), px('meta'), px('list'), px('prose'), px('h3')]).toEqual([13, 14, 16, 16, 16])
    expect(sheet('fonts.css')).toContain("@import './floor.css';")
  })

  it("holds another person's cursor name at the tag size", () => {
    expect(sheet('floor.css')).toContain('.ProseMirror .remote-caret .remote-caret__name { font-size: max(0.75rem, 12px); line-height: calc(4 / 3); }')
    // A rename upstream would leave the override matching nothing.
    expect(readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8')).toContain('.ProseMirror .remote-caret__name {')
  })

  it('gives the phone task page one heading that names the task', async () => {
    const { container } = await render(
      <PhoneTaskView heading="Renew passport" title={<textarea aria-label="Title" />} done={false} priority={4}
        schedule={[]} details={[]} backLabel="Today" notes={null} openFact={null} onBack={noop} onToggle={noop} onFact={noop} />,
    )
    expect([...container.querySelectorAll('h1')].map((h) => h.textContent)).toEqual(['Renew passport'])
  })

  it('keeps that one heading when the notes hold a Heading 1', async () => {
    const h1 = schema.nodes.heading.create({ level: 1 }, schema.text('Plan'))
    const notes = document.createElement('div')
    notes.append(DOMSerializer.fromSchema(schema).serializeNode(h1))
    const { container } = await render(
      <PhoneTaskView heading="Renew passport" title={<textarea aria-label="Title" />} done={false} priority={4} backLabel="Today"
        schedule={[]} details={[]} notes={<div ref={(el) => { el?.append(notes) }} />} openFact={null} onBack={noop} onToggle={noop} onFact={noop} />,
    )
    expect(container.textContent).toContain('Plan')
    expect(container.querySelectorAll('h1')).toHaveLength(1)
    // The editor reads its own drawing back as level 1, and a pasted h1 too.
    const level = (el: HTMLElement) => DOMParser.fromSchema(schema).parse(el).firstChild!.attrs.level
    expect(level(notes)).toBe(1)
    const pasted = document.createElement('div')
    pasted.innerHTML = '<h1>Plan</h1>'
    expect(level(pasted)).toBe(1)
  })
})
