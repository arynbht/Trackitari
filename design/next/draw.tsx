import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { openSample } from "@/native/sample";
import { openApp } from "@/ui/app";
import { Button } from "@/ui/button";
import { SelectField, TextField } from "@/ui/field";
import { PageTop } from "@/ui/page-top";
import "@/ui/global.css";
import s from "./draw.module.css";

const Part = ({ title, why, children }: { title: string; why?: string; children: ReactNode }) => (
  <section className={s.part}>
    <div>
      <h2>{title}</h2>
      {why ? <p>{why}</p> : null}
    </div>
    <div>{children}</div>
  </section>
);

const Tool = ({
  name,
  says,
  more,
  children,
}: {
  name: string;
  says: ReactNode;
  more?: ReactNode;
  children?: ReactNode;
}) => (
  <li>
    <div>
      <b>{name}</b>
      <p>{says}</p>
      {more ? <small>{more}</small> : null}
    </div>
    {children}
  </li>
);

const Client = ({ is, open }: { is: string; open?: boolean }) => (
  <div className={s.pick}>
    <select aria-label="Client" defaultValue={is} data-open={open || undefined}>
      {[
        ...new Set([
          is,
          "Harbor Dental",
          "Northline Freight",
          "Calloway Architects",
          "Not for a client",
          "Stop reading this folder",
        ]),
      ].map((c) => (
        <option key={c}>{c}</option>
      ))}
    </select>
  </div>
);

function Start() {
  return (
    <main>
      <div className="field">
        <div className={s.bar}>
          <b className={s.brand}>Trackitari</b>
        </div>
        <div className={s.hello}>
          <div>
            <h1>
              <span>Every hour becomes a block.</span>
              <span style={{ color: "var(--sun)" }}>Yours start at $110.</span>
            </h1>
            <p className={s.lead}>
              Wider is longer and taller is a higher rate, so its area is the money. Fill in what you know. All of it
              can wait or change later.
            </p>
          </div>
          <div className={s.sky}>
            <small>9 am</small>
            <small>10 am</small>
            <div className={s.block}>
              <b>Harbor Dental</b>
              <strong>$110</strong>
              <span>1:00 at $110</span>
            </div>
          </div>
        </div>
      </div>
      <Part title="You" why="This goes at the top of your invoices.">
        <div className={s.form}>
          <TextField label="Your name or business" defaultValue="Pike Software" className={s.wide} />
          <TextField label="Usual rate an hour" defaultValue="110" inputMode="decimal" />
          <SelectField label="Currency" hint="From this computer’s region">
            <option>US dollar</option>
          </SelectField>
        </div>
      </Part>
      <Part title="Your first client" why="A client keeps one colour everywhere.">
        <div className={s.form}>
          <TextField label="Name" defaultValue="Harbor Dental" />
          <TextField label="Rate an hour" placeholder="Your usual, 110" />
          <fieldset className={`${s.colours} ${s.wide}`}>
            <legend>Colour</legend>
            {["sun", "coral", "sky", "mint", "lilac", "sand"].map((c) => (
              <i key={c} data-on={c === "sun" || undefined} style={{ background: `var(--${c})` }} />
            ))}
          </fieldset>
        </div>
      </Part>
      <Part
        title="Tools on this computer"
        why="They fill in your day, so you type less. Each is off until you turn it on."
      >
        <ul className={s.rows}>
          <Tool
            name="Project folders"
            says="Reads when you committed, to which project, and the message. Never your code."
            more="Git was found on this computer."
          >
            <Button>Choose folders</Button>
          </Tool>
          <Tool
            name="Claude Code"
            says="Reads when each session ran and in which folder. Never what was said in it."
            more="Claude Code was found on this computer."
          >
            <Button>Turn on</Button>
          </Tool>
          <Tool
            name="Calendar"
            says="Shows today’s meetings as blocks to keep or drop."
            more="Works with Google, Outlook and Apple calendars."
          >
            <Button>Add a calendar</Button>
          </Tool>
        </ul>
      </Part>
      <div className={s.go}>
        <Button look="main">Start my day</Button>
        <p>Everything stays in one file on this computer. There is no account, and your work isn’t sent anywhere.</p>
      </div>
    </main>
  );
}

function Tools() {
  return (
    <main>
      <PageTop here="/settings" title="Three tools fill in your day." attention="One folder has no client yet." />
      <Part title="Project folders" why="Reads when you committed and the message. Never your code.">
        <ul className={s.rows}>
          <Tool name="harbor-booking" says="Last commit today at 12:18" more="C:\Users\pike\Projects\harbor-booking">
            <Client is="Harbor Dental" />
          </Tool>
          <Tool name="northline-app" says="Last commit yesterday at 4:52" more="C:\Users\pike\Projects\northline-app">
            <Client is="Northline Freight" />
          </Tool>
          <Tool
            name="menu-board"
            says={<span className={s.good}>6 commits this week are waiting for a client</span>}
            more="C:\Users\pike\Projects\menu-board"
          >
            <Client is="Choose a client" open />
          </Tool>
        </ul>
        <div className={s.after}>
          <Button>Add folders</Button>
        </div>
      </Part>
      <Part title="Claude Code" why="Reads when each session ran and in which folder. Never what was said in it.">
        <ul className={s.rows}>
          <Tool
            name="On"
            says="Two sessions today, both in harbor-booking"
            more="A session goes to its folder’s client."
          >
            <Button>Turn off</Button>
          </Tool>
        </ul>
      </Part>
      <Part title="Calendar" why="A meeting becomes a block when you say so.">
        <ul className={s.rows}>
          <Tool
            name="Work calendar"
            says="Read 4 minutes ago. One meeting left today."
            more="An event with a client’s name in it goes to that client."
          >
            <Button>Remove</Button>
          </Tool>
        </ul>
        <div className={s.after}>
          <Button>Add another calendar</Button>
        </div>
      </Part>
    </main>
  );
}

const SIZES = [40, 41, 41, 0, 0, 43, 44, 46, 47, 47, 0, 49, 51, 52];
const DAYS = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"];

function Backups({ asking = false }: { asking?: boolean }) {
  return (
    <main style={{ position: "relative" }}>
      <PageTop here="/settings" title="Your last copy is from today, 9:04 am." attention="All 11 are on this computer.">
        <ol className={s.days} aria-label="The last 14 days">
          {SIZES.map((h, i) => (
            <li key={i}>
              {DAYS[i % 7]}
              <i data-none={h ? undefined : true} style={h ? { height: h } : undefined} />
            </li>
          ))}
        </ol>
      </PageTop>
      <Part title="A second place" why="If this computer is lost or breaks, copies on it go too.">
        <ul className={s.rows}>
          <Tool
            name="Not chosen yet"
            says="Pick a folder that is somewhere else: a USB drive, or one that OneDrive or Dropbox keeps."
            more="Each day’s copy is saved there as well."
          >
            <Button look="main">Choose a folder</Button>
          </Tool>
        </ul>
      </Part>
      <Part title="Copies" why="One a day and one before every update. The last 30 are kept.">
        <ul className={s.rows}>
          {[
            ["Today, 9:04 am", "412 entries, 5 clients"],
            ["Yesterday, 8:51 am", "405 entries, 5 clients"],
            ["Monday, 9:12 am", "398 entries, 5 clients, made before an update"],
            ["Friday, 8:40 am", "381 entries, 4 clients"],
          ].map(([when, what]) => (
            <Tool key={when} name={when!} says={what}>
              <Button>Go back to this</Button>
            </Tool>
          ))}
        </ul>
        <div className={s.after}>
          <Button>Make a copy now</Button>
          <Button look="text">Show all 11</Button>
          <Button look="text">Open the folder</Button>
        </div>
      </Part>
      {asking ? (
        <div className={s.window}>
          <div role="dialog" aria-label="Go back to Friday?">
            <h2>Go back to Friday, 8:40 am?</h2>
            <p>
              31 entries and one client added since then will be gone from your pages. Trackitari first copies what you
              have now, so you can come back to it.
            </p>
            <div className={s.after}>
              <Button look="main">Go back to Friday</Button>
              <Button>Keep what I have</Button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

const LINES = [
  ["Dec 8", "Booking page shows open times only", "6:30 at $120", "$780"],
  ["Dec 9", "Stopped two people booking the same slot", "5:15 at $120", "$630"],
  ["Dec 10", "Text reminders the day before", "8:00 at $120", "$960"],
];
const PAY = [
  ["Account name", "Pike Software"],
  ["Bank", "First Example Bank"],
  ["Reference", "Invoice 1042"],
  ["Routing number", "000 000 000"],
  ["Account number", "0000 1234"],
  ["Account type", "Business checking"],
];

function Invoice() {
  return (
    <main>
      <PageTop here={"/money" as never} title="$2,370 to Harbor Dental," attention="ready to send." />
      <div className={s.bill}>
        <article className={s.sheet} data-look="light">
          <header className={s.head}>
            <address>
              <b>Pike Software</b>
              {"18 Example Street\nSpringfield"}
            </address>
            <address>
              <b>For Harbor Dental</b>
              {"4 Sample Road\nSpringfield"}
            </address>
            <dl>
              {[
                ["Invoice", "1042"],
                ["Dated", "Dec 31, 2026"],
                ["Due", "Jan 14, 2027"],
              ].map(([a, b]) => (
                <div key={a}>
                  <dt>{a}</dt>
                  <dd>{b}</dd>
                </div>
              ))}
            </dl>
          </header>
          <section className={s.group}>
            <h3>
              <span>Booking page</span>
              <span>$2,370</span>
            </h3>
            <ul>
              {LINES.map((line) => (
                <li key={line[0]}>
                  {line.map((x) => (
                    <span key={x}>{x}</span>
                  ))}
                </li>
              ))}
            </ul>
          </section>
          <dl className={s.totals}>
            <div>
              <dt>Total</dt>
              <dd>$2,370</dd>
            </div>
          </dl>
          <section className={s.pay}>
            <h3>How to pay</h3>
            <p>By bank transfer, by January 14. Please put the reference on it.</p>
            <dl>
              {PAY.map(([a, b]) => (
                <div key={a}>
                  <dt>{a}</dt>
                  <dd>{b}</dd>
                </div>
              ))}
            </dl>
          </section>
        </article>
        <ol className={s.steps}>
          <li>
            <h2>Save it as a PDF</h2>
            <p>It gets number 1042 and today’s date, and its hours count as billed.</p>
            <Button look="main">Save the PDF</Button>
          </li>
          <li>
            <h2>Email it</h2>
            <p>Your own email opens with the words written. You add the PDF and press send.</p>
            <Button>Write the email</Button>
          </li>
          <li>
            <h2>When the money arrives</h2>
            <p>Look in your bank account, then say so here.</p>
            <Button>Mark it paid</Button>
          </li>
          <li>
            <Button look="text">Change the lines</Button>
          </li>
        </ol>
      </div>
    </main>
  );
}

function Paid() {
  return (
    <main>
      <PageTop here="/settings" title="Your invoices say how to pay you." />
      <Part
        title="How you get paid"
        why="Printed at the bottom of every invoice. Kept in your data file, and nowhere else."
      >
        <div className={s.form}>
          <SelectField label="Your bank is in" className={s.wide} hint="Decides what a bank there asks for">
            <option>United States</option>
          </SelectField>
          <TextField label="Account name" defaultValue="Pike Software" />
          <TextField label="Bank" defaultValue="First Example Bank" />
          <TextField label="Routing number" defaultValue="000000000" hint="9 digits" />
          <TextField label="Account number" defaultValue="00001234" />
          <SelectField label="Account type">
            <option>Business checking</option>
          </SelectField>
          <TextField
            label="Anything else they should know"
            className={s.wide}
            placeholder="Checks go to the address above"
          />
        </div>
        <div className={s.after}>
          <Button look="main">Save</Button>
          <Button look="text">See it on an invoice</Button>
        </div>
        <p className={s.note}>
          An invoice keeps the details it was made with. Changing them here changes new ones only.
        </p>
      </Part>
    </main>
  );
}

const PAGES: Record<string, () => ReactNode> = {
  start: () => <Start />,
  tools: () => <Tools />,
  backups: () => <Backups />,
  restore: () => <Backups asking />,
  invoice: () => <Invoice />,
  paid: () => <Paid />,
};
openApp(await openSample());
createRoot(document.getElementById("root")!).render(PAGES[location.hash.slice(1)]!());
