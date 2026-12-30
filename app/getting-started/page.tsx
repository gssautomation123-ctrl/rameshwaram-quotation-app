import type { ReactNode } from 'react'
import Link from 'next/link'
import { Calendar, CircleQuestionMark, History, House, Settings, Users, Utensils } from 'lucide-react'
import AppSidebar from '../components/AppSidebar'
import { Flower } from '../components/ui'
import HowTo from './HowTo'

const steps: { who: 'You' | 'Client' | 'By itself'; petals: number; title: string; text: string }[] = [
  { who: 'You', petals: 0, title: 'Add the event', text: 'On the Events page, press New event. Choose the client, the dates and the venue. A client with an account can also ask for an event, and it shows up in the same list.' },
  { who: 'You', petals: 0, title: 'Send the menu link', text: 'Press Copy menu link next to the event and send it on WhatsApp or email. The client needs no password for this link.' },
  { who: 'Client', petals: 0, title: 'Choose the menu', text: 'On their phone, the client picks the meals, the number of guests and the dishes, then sends it. Their menu now closes, and the event says Menu to review.' },
  { who: 'You', petals: 1, title: 'Check and send the quotation', text: 'Press Review menu. Check the guests and the price of each meal. If you change anything, press Save changes. Then press Send to client.' },
  { who: 'You', petals: 2, title: 'Confirm the event', text: 'When the client says yes, press the three dots next to the event and choose Confirm event.' },
  { who: 'By itself', petals: 3, title: 'Serve the event', text: 'On the day, the event shows at the top of the Events page. After the last day it moves to Past.' },
]

const words: [string, string][] = [
  ['No menu yet', 'The client has not sent a menu. Send them the link, or remind them.'],
  ['Menu to review', 'The menu is in. Check it and send the quotation.'],
  ['Quotation sent', 'The client has it. Wait for their yes, then confirm the event.'],
  ['Change requested', 'The client wants a different menu. Press Allow change if that is fine.'],
  ['Quotation being changed', 'You unlocked a sent quotation. Send it again when it is ready.'],
  ['Confirmed', 'Everything is agreed.'],
  ['Served', 'The event is over. You find it under Past.'],
  ['Date passed', 'The date went by, but nobody confirmed the event.'],
]

const places = [
  { href: '/', Icon: House, name: 'Events', text: 'Your start page. Every event, how far it is, and what to do next. The tab Waiting for you lists what needs the cafe.' },
  { href: '/calendar', Icon: Calendar, name: 'Calendar', text: 'All events by month or as a list. Print it, or save it as Word or PDF.' },
  { href: '/clients', Icon: Users, name: 'Clients', text: 'Names, phone numbers, GST numbers and addresses. Correct them here, or save the list as Excel or PDF.' },
  { href: '/menu-manager', Icon: Utensils, name: 'Menu', text: 'The meals, counters and dishes your clients choose from, and ready-made packages.' },
  { href: '/logs', Icon: History, name: 'Activity', text: 'Who did what and when, for example who sent a quotation or changed a menu.' },
  { href: '/settings', Icon: Settings, name: 'Settings', text: 'Cafe details, the bank account on quotations, daily reminders and who can log in.' },
  { href: '/getting-started', Icon: CircleQuestionMark, name: 'Getting started', text: 'This page. Come back any time you are not sure.' },
]

const firstDay: [string, string][] = [
  ['Check the bank account', 'Open Settings and look at Bank account. These details are printed on every quotation, so compare them with a cheque or the bank app.'],
  ['Add your team', 'Open Settings, then People, then Add a person. Give everyone their own login, so Activity shows the right name. Remove people who have left.'],
  ['Fill in the dishes', 'Open Menu and add the dishes for each meal. A meal without dishes still works, but the client then has to type the dishes.'],
  ['Choose who gets reminders', 'Open Settings, then Reminders. Fill in the email or WhatsApp number and press Check and send now to see if it works.'],
  ['Try one event yourself', 'Add an event with your own name as the client, open the menu link on your phone and send a menu. Cancel the event when you are done.'],
]

const rules: [string, string][] = [
  ['Menus close 2 days before the event', 'After that a client cannot change the menu, unless you turn it on for them. If you add an event that is already this close, the client can still choose the menu once.'],
  ['A sent menu closes too', 'The client then has to ask for a change. When you allow it, they can send a new menu once.'],
  ['A sent quotation is locked', 'Nobody can change it by accident. Press Unlock to make changes first. The client cannot open the quotation until you send it again.'],
  ['Prices start from the standard rates', 'More guests or more days give a lower price per plate. You can type any other price in the quotation.'],
  ['A new menu brings back the standard prices', 'If you agreed a special price, type it again after the client changes the menu. The old price is still in Old versions.'],
  ['A changed menu needs a new yes', 'If a client changes the menu of a confirmed event, check it, send the quotation again and confirm the event again.'],
  ['GST is always 18%', 'It is added to the total of all meals.'],
  ['Every saved version is kept', 'You can look at an old version or go back to it at any time.'],
]

const clientPages: [string, string][] = [
  ['The menu link', 'The page where they choose the meals, guests and dishes. Anyone with the link can open it, so send it only to the client.'],
  ['Their own account', 'Clients can make a login for themselves. There they ask for a new event, see how far their event is, open the quotation and ask to change the menu. They only see their own events.'],
  ['What they never see', 'Your notes, other clients, and a quotation you have not sent yet.'],
]

const H2 = ({ id, children }: { id: string; children: ReactNode }) => <h2 id={id} className="text-xl lg:text-[22px] font-bold tracking-tight mt-10 mb-1 scroll-mt-20 lg:scroll-mt-6">{children}</h2>
const List = ({ items }: { items: [string, string][] }) => (
  <dl className="rounded-[14px] bg-white px-5 mt-3">
    {items.map(([name, text]) => (
      <div key={name} className="grid sm:grid-cols-[260px_1fr] gap-x-6 gap-y-0.5 py-3.5 border-b border-gray-200 last:border-0">
        <dt className="font-semibold">{name}</dt><dd className="text-gray-600">{text}</dd>
      </div>
    ))}
  </dl>
)
const Picture = ({ src, alt, width, height, className = '' }: { src: string; alt: string; width: number; height: number; className?: string }) => (
  <img src={src} alt={alt} width={width} height={height} loading="lazy" className={`rounded-[14px] border border-gray-200 bg-white h-auto ${className}`} />
)

export default function GettingStartedPage() {
  return (
    <div className="flex h-dvh">
      <AppSidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-4xl px-4 lg:px-8 pt-[74px] lg:pt-7 pb-28 lg:pb-14">
          <h1 className="text-2xl lg:text-[30px] font-bold tracking-tight">Getting started</h1>
          <p className="mt-1.5 text-base text-gray-600">This app takes a catering event from the first call to the day you serve it: the client chooses the menu on their phone, and you send the quotation.</p>
          <nav aria-label="On this page" className="mt-4 flex flex-wrap gap-2 print:hidden">
            {[['flow', 'The whole flow'], ['places', 'What is where'], ['how', 'How do I…'], ['rules', 'What the app does by itself'], ['clients', 'What clients see'], ['first', 'Your first day']].map(([id, name]) => (
              <a key={id} href={`#${id}`} className="inline-flex items-center h-9 max-lg:h-11 px-3.5 rounded-full bg-white font-medium text-leaf-700 hover:bg-leaf-50">{name}</a>
            ))}
          </nav>

          <H2 id="flow">The whole flow</H2>
          <p className="text-gray-600">Six steps, always in this order.</p>
          <ol className="rounded-[14px] bg-white px-5 mt-3">
            {steps.map((s, i) => (
              <li key={s.title} className="flex items-start gap-4 py-4 border-b border-gray-200 last:border-0">
                <Flower done={s.petals} waiting={s.petals < 2} size={40} />
                <div className="min-w-0">
                  <h3 className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[16.5px] font-semibold">{i + 1}. {s.title}
                    <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-medium ${s.who === 'You' ? 'bg-leaf-100 text-leaf-900' : s.who === 'Client' ? 'bg-amber-100 text-amber-900' : 'bg-gray-100 text-gray-700'}`}>{s.who}</span>
                  </h3>
                  <p className="mt-0.5 text-gray-600">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-gray-600">The flower shows how far an event is. Its four petals are menu, sent, confirmed and served. A yellow petal means the event is waiting for its next step, so it is also in the tab Waiting for you.</p>
          <h3 className="mt-6 font-semibold text-[16.5px]">The words next to the flower</h3>
          <List items={words} />

          <H2 id="places">What is where</H2>
          <p className="text-gray-600">On a computer the pages are on the left. On a phone they are at the bottom, and the rest is under More. You only see the pages you are allowed to open.</p>
          <ul className="mt-3 grid sm:grid-cols-2 gap-3">
            {places.map(({ href, Icon, name, text }) => (
              <li key={name}>
                <Link href={href} className="h-full flex gap-3.5 rounded-[14px] bg-white p-4 hover:bg-leaf-50">
                  <Icon size={22} strokeWidth={1.8} className="shrink-0 mt-0.5 text-leaf-700" />
                  <span><b className="block font-semibold text-[16px]">{name}</b><span className="text-gray-600">{text}</span></span>
                </Link>
              </li>
            ))}
          </ul>
          <h3 className="mt-6 mb-2 font-semibold text-[16.5px]">The Events page</h3>
          <Picture src="/guide/events.webp" alt="The Events page with a list of events, each with a flower and a button for the next step" width={1200} height={600} className="w-full" />
          <p className="mt-2 text-gray-600">The green button on each row is always the next step. The three dots on the right hold everything else, such as Confirm event and Cancel event.</p>
          <h3 className="mt-6 mb-2 font-semibold text-[16.5px]">A quotation</h3>
          <Picture src="/guide/quotation.webp" alt="A quotation with its meals on the left, and the total and buttons on the right" width={1200} height={760} className="w-full" />
          <p className="mt-2 text-gray-600">The quotation is on the left, just as the client gets it. The total and the buttons are on the right. On a phone they are above the quotation, and Send to client stays at the bottom of the screen. The tabs at the top open the event details and the old versions.</p>

          <H2 id="how">How do I…</H2>
          <HowTo />

          <H2 id="rules">What the app does by itself</H2>
          <p className="text-gray-600">Good to know, because it can surprise you the first time.</p>
          <List items={rules} />

          <H2 id="clients">What clients see</H2>
          <div className="mt-3 flex flex-col sm:flex-row gap-5 items-start">
            <Picture src="/guide/client-menu.webp" alt="The menu page on a client's phone, with dishes to tick" width={585} height={1170} className="w-52 shrink-0 max-sm:mx-auto" />
            <dl className="flex-1 rounded-[14px] bg-white px-5">
              {clientPages.map(([name, text]) => (
                <div key={name} className="py-3.5 border-b border-gray-200 last:border-0"><dt className="font-semibold">{name}</dt><dd className="mt-0.5 text-gray-600">{text}</dd></div>
              ))}
            </dl>
          </div>

          <H2 id="first">Your first day</H2>
          <p className="text-gray-600">Do these once, when you take over the app. You need a login that can open Settings and Menu.</p>
          <List items={firstDay} />
        </div>
      </main>
    </div>
  )
}
