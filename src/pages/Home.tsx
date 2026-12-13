import { Agents } from '../sections/Agents'
import { Console } from '../sections/Console'
import { Ai } from '../sections/Ai'
import { Budget } from '../sections/Budget'
import { Charts } from '../sections/Charts'
import { Compare } from '../sections/Compare'
import { Cta } from '../sections/Cta'
import { Distribution } from '../sections/Distribution'
import { Faq } from '../sections/Faq'
import { Hero } from '../sections/Hero'
import { Hosting } from '../sections/Hosting'
import { Install } from '../sections/Install'
import { Knowledge } from '../sections/Knowledge'
import { Languages } from '../sections/Languages'
import { Savings } from '../sections/Savings'
import { Security } from '../sections/Security'
import { Themes } from '../sections/Themes'
import { Tools } from '../sections/Tools'
import { Verify } from '../sections/Verify'
import { WhatsNew } from '../sections/WhatsNew'

export function Home() {
  return (
    <>
      <Hero />
      <Savings />
      <Charts />
      <Tools />
      <Compare />
      <Knowledge />
      <Budget />
      <Ai />
      <Hosting />
      <Security />
      <Console />
      <Agents />
      <Themes />
      <Languages />
      <Distribution />
      <Verify />
      <WhatsNew />
      <Install />
      <Faq />
      <Cta />
    </>
  )
}
