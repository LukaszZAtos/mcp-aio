/*
  The questions live in content.ts. One answer ended with the commit of the
  last CI run, and a fixed commit goes stale as soon as main moves. This file
  replaces that sentence with a rule that holds on every push, so the answer
  cannot name an old run.
*/
import { FAQ } from './content'

const LAST_RUN = /The last CI run on main, commit [0-9a-f]+, passed\./
const CI_RULE = 'CI runs the same suites on every push to main.'

export const FAQ_ITEMS = FAQ.items.map((item) => ({ ...item, a: item.a.replace(LAST_RUN, CI_RULE) }))
