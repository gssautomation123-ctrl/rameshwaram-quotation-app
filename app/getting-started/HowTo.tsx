'use client'
import { useState } from 'react'
import { Search } from 'lucide-react'
import { field } from '../components/ui'

const topics: { title: string; items: [string, string][] }[] = [
  {
    title: 'Events',
    items: [
      ['Find an event', 'Type a client, venue, city or event code in the search box on the Events page. It looks through past events too.'],
      ['See what needs me', 'Open the tab Waiting for you. The yellow number next to Events counts them.'],
      ['Write a note for the team', 'Press Add a note next to the event. Clients never see it.'],
      ['Confirm or cancel an event', 'Press the three dots next to the event. A cancelled event moves to Past, and the client sees that it was cancelled.'],
      ['Change dates, venue or client details', 'Open the quotation, then the tab Event details. Press Save changes and write a few words about what you changed.'],
    ],
  },
  {
    title: 'Quotations',
    items: [
      ['Change a price or the number of guests', 'Type in the boxes next to the meal. The total and GST change at once. Press Save changes when you are done, because you can only send a saved quotation.'],
      ['Send it to the client', 'Press Send to client. They get an email with the PDF. If the email could not be sent you will see a message, so you can send the PDF yourself.'],
      ['Save it as a file', 'Open the quotation and press PDF or Word under the total. The PDF can only print English letters, so use Word for other languages.'],
      ['Change a quotation I already sent', 'Press Unlock, make your changes, save them and send it again. Until then the client cannot open it.'],
      ['Go back to an earlier version', 'Open the tab Old versions and press Use this one. What you have now is kept too.'],
      ['Leave out a term or Annexure C', 'Untick it. It will not be in the PDF, the Word file or the client’s view.'],
      ['Move a meal up or down', 'Press the arrows next to the name of the meal.'],
      ['Work on it with a colleague', 'If someone else saved while you had the quotation open, the app tells you before you save over their work. Press Load latest menu from client to see the newest version.'],
    ],
  },
  {
    title: 'The client’s menu',
    items: [
      ['Send the menu link again', 'Press the three dots next to the event and choose Copy menu link. The link stays the same.'],
      ['Let a client change a menu they already sent', 'If they asked for a change, press Allow change on the Events page. Otherwise open the quotation and turn on Client can change the menu. They can then send a new menu once.'],
      ['Stop a client from changing the menu', 'Turn off Client can change the menu, or choose Lock menu for client under the three dots.'],
      ['See only the menu', 'Press the three dots next to the event and choose See the menu. You can save it as a PDF there.'],
    ],
  },
  {
    title: 'Dishes and packages',
    items: [
      ['Add a dish', 'Open Menu, choose the meal and press Add dish under the counter.'],
      ['Add a counter or a meal', 'Press Add a counter at the bottom of the meal, or Add a meal at the top.'],
      ['Limit how many dishes clients can pick', 'Under the name of the counter, choose for example Clients pick up to 3.'],
      ['Make a package', 'Open Ready-made packages and press New package. Clients can then add all its dishes at once.'],
      ['Remove a dish', 'Press the cross next to it. Quotations that already have the dish keep it.'],
    ],
  },
  {
    title: 'Clients and calendar',
    items: [
      ['Add a client', 'You add a client while making a new event. Type the name and choose Add as a new client.'],
      ['Correct a client’s details', 'Open Clients and press Edit next to the name.'],
      ['Print or save the calendar or the client list', 'Press Print or export on that page. You can choose the dates or the details, and save it as a file.'],
    ],
  },
  {
    title: 'Team and settings',
    items: [
      ['Let someone new log in', 'Open Settings, then People, then Add a person. Copy the password at once, because it is shown only one time.'],
      ['Choose what someone can open', 'Open Settings, then People, and press Edit next to the name. They can only see and change what you tick.'],
      ['Change the bank account on quotations', 'Open Settings, type it under Bank account and save.'],
      ['Get a daily reminder', 'Open Settings, then Reminders. Each morning after 9:30 you get one message with events coming up, menus to review and quotations not sent. When there is nothing to report, no message comes.'],
      ['See who changed something', 'Open Activity. Each quotation also shows its own list under Old versions.'],
      ['Reset a forgotten password', 'Someone who can open Settings goes to People, presses Edit next to the name and types a new password.'],
    ],
  },
]

export default function HowTo() {
  const [search, setSearch] = useState('')
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const found = topics
    .map(t => ({ ...t, items: t.items.filter(item => words.every(word => `${t.title} ${item.join(' ')}`.toLowerCase().includes(word))) }))
    .filter(t => t.items.length > 0)

  return (
    <>
      <label className="relative block mt-2 print:hidden">
        <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
        <input value={search} onChange={e => setSearch(e.target.value)} aria-label="Find an answer" placeholder="Find an answer, for example: price" className={`${field} w-full pl-9`} />
      </label>
      {found.length === 0 && <p className="mt-3 rounded-[14px] bg-white px-5 py-6 text-gray-600">Nothing found. Try one simple word, for example menu or email.</p>}
      {found.map(t => (
        <section key={t.title}>
          <h3 className="text-[16.5px] font-semibold mt-5 mb-2">{t.title}</h3>
          <dl className="rounded-[14px] bg-white px-5">
            {t.items.map(([question, answer]) => (
              <div key={question} className="grid sm:grid-cols-[260px_1fr] gap-x-6 gap-y-0.5 py-3.5 border-b border-gray-200 last:border-0">
                <dt className="font-semibold">{question}</dt><dd className="text-gray-600">{answer}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </>
  )
}
