import { useState } from 'react'

import { Accordion } from '../components/Accordion'
import { Button } from '../components/ButtonAction'
import { CodeBlock } from '../components/CodeBlock'
import { Frame } from '../components/Frame'
import { Leader } from '../components/Leader'
import { Modal } from '../components/Modal'
import { PageHeader } from '../components/PageHeader'
import { Panel } from '../components/Panel'
import { Prose } from '../components/Prose'
import { Tag } from '../components/Tag'
import { brand, compare, faq, plans, pricingCopy, type Plan } from '../content'
import { cx } from '../lib/cx'
import { useTitle } from '../lib/useTitle'

export function Pricing() {
  useTitle('INSTALL')
  const [chosen, setChosen] = useState<Plan | null>(null)

  return (
    <Frame wide>
      <PageHeader kicker={pricingCopy.title} title="$0, MIT" intro={pricingCopy.intro} />

      <div className="grid gap-5 md:grid-cols-3">
        {plans.map((p) => (
          <Panel
            key={p.id}
            as="article"
            tone={p.featured ? 'line' : 'faint'}
            aria-labelledby={`plan-${p.id}`}
            className={cx('flex flex-col gap-4 p-4', p.featured && 'shadow-glow-sm')}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id={`plan-${p.id}`} className="m-0 text-title font-normal">
                {p.name}
              </h2>
              {p.featured && <Tag tone="fill">RECOMMENDED</Tag>}
            </div>
            <p className="m-0 flex items-baseline gap-2">
              <span className="text-display">${p.price}</span>
              <span className="text-body text-ph-dim">{p.unit}</span>
            </p>
            <p className="m-0 min-h-[2.2em] text-lead normal-case text-ph-dim">
              <Prose text={p.blurb} />
            </p>
            <ul className="m-0 flex flex-1 list-none flex-col gap-1 p-0 text-body">
              {p.features.map((f) => (
                <li key={f} className="flex gap-2">
                  <span aria-hidden="true">+</span>
                  <span className="min-w-0">
                    <Prose text={f} />
                  </span>
                </li>
              ))}
            </ul>
            <Button variant={p.featured || p.id === 'package' ? 'fill' : 'line'} onClick={() => setChosen(p)} className="w-full">
              {p.cta} <span aria-hidden="true">{'↵'}</span>
            </Button>
          </Panel>
        ))}
      </div>

      <section aria-labelledby="compare-h" className="flex flex-col gap-2">
        <Leader className="text-lead">
          <h2 id="compare-h" className="m-0 text-lead font-normal">
            {pricingCopy.compareTitle}
          </h2>
        </Leader>
        <div className="scroll-ph focus-ring overflow-x-auto" tabIndex={0} role="region" aria-label="Route comparison table">
          <table className="w-full min-w-[560px] border-collapse text-left text-body">
            <thead>
              <tr>
                <th scope="col" className="py-1.5 pr-3 font-normal text-ph-dim">
                  FEATURE
                </th>
                {plans.map((p) => (
                  <th key={p.id} scope="col" className="py-1.5 pr-3 font-normal">
                    {p.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {compare.map((r) => (
                <tr key={r.row} className="border-t-2 border-dotted border-ph-faint">
                  <th scope="row" className="py-1.5 pr-3 font-normal text-ph-dim">
                    {r.row}
                  </th>
                  {r.values.map((v, i) => (
                    <td key={i} className="py-1.5 pr-3">
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="faq-h" className="flex flex-col gap-2">
        <Leader className="text-lead">
          <h2 id="faq-h" className="m-0 text-lead font-normal">
            {pricingCopy.faqTitle}
          </h2>
        </Leader>
        <Accordion items={faq} />
      </section>

      <InstallModal plan={chosen} onClose={() => setChosen(null)} />
    </Frame>
  )
}

function InstallModal({ plan, onClose }: { plan: Plan | null; onClose: () => void }) {
  return (
    <Modal open={plan !== null} onClose={onClose} title={`${pricingCopy.installTitle} / ${plan?.name ?? ''}`} wide>
      <div className="flex flex-col gap-4">
        <p className="m-0 text-lead normal-case text-ph-dim">
          <Prose text={plan?.blurb ?? ''} />
        </p>
        <CodeBlock lines={plan?.cmd ?? []} />
        <p className="m-0 text-body text-ph-dim">
          <Prose text={pricingCopy.installNote} />
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <a
            href={brand.domainUrl}
            target="_blank"
            rel="noreferrer"
            className="focus-ring inline-flex min-h-10 items-center gap-1 underline decoration-ph-faint decoration-2 underline-offset-4 hover:decoration-ph"
          >
            {pricingCopy.installLink} <span aria-hidden="true">{'↗'}</span>
            <span className="sr-only">(opens in a new tab)</span>
          </a>
          <Button variant="fill" size="sm" onClick={onClose} data-autofocus>
            DONE <span aria-hidden="true">{'↵'}</span>
          </Button>
        </div>
      </div>
    </Modal>
  )
}
