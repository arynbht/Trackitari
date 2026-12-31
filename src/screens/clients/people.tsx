import { useState } from "react";
import type { ContactRow } from "@/data/contacts";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { Outside } from "@/ui/outside";
import { useAction } from "@/ui/use-action";
import { DeleteButton } from "./delete-button";
import parts from "./parts.module.css";
import { Section } from "./section";
import { deleteContact, saveContact } from "./actions";
import styles from "./client.module.css";

/** The people at a client, and how to reach them. */
export function People({ clientId, people }: { clientId: string; people: ContactRow[] }) {
  const [open, setOpen] = useState<{ person: ContactRow | null } | null>(null);
  const close = () => setOpen(null);
  return (
    <Section
      title="People"
      action={
        <Button look="text" aria-label="Add a person" onClick={() => setOpen({ person: null })}>
          Add
        </Button>
      }
    >
      {people.length ? (
        <ul>
          {people.map((person) => (
            <li key={person.id} className={styles.contact}>
              <div>
                <b>{person.name}</b>
                <Button look="text" aria-label={`Change ${person.name}`} onClick={() => setOpen({ person })}>
                  Change
                </Button>
              </div>
              {person.role ? <p>{person.role}</p> : null}
              {person.email ? <Outside href={`mailto:${person.email}`}>{person.email}</Outside> : null}
              {person.phone ? (
                <Outside href={`tel:${person.phone.replace(/[^\d+]/g, "")}`}>{person.phone}</Outside>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className={parts.none}>Nobody yet.</p>
      )}
      <Dialog open={open !== null} onClose={close} title={open?.person ? "Change this person" : "Add a person"}>
        <ContactForm clientId={clientId} person={open?.person ?? null} onDone={close} />
      </Dialog>
    </Section>
  );
}

type FormProps = { clientId: string; person: ContactRow | null; onDone: () => void };

function ContactForm({ clientId, person, onDone }: FormProps) {
  const [fields, setFields] = useState(() => ({
    name: person?.name ?? "",
    role: person?.role ?? "",
    email: person?.email ?? "",
    phone: person?.phone ?? "",
  }));
  const { run, busy, error } = useAction();
  const field = (name: keyof typeof fields) => ({
    value: fields[name],
    onChange: (event: { target: { value: string } }) => setFields({ ...fields, [name]: event.target.value }),
  });
  return (
    <form
      className={parts.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(() => saveContact({ id: person?.id ?? null, clientId, ...fields }), onDone);
      }}
    >
      <TextField label="Name" required maxLength={160} {...field("name")} />
      <TextField label="What they do" hint="Such as office manager, gets the invoices." {...field("role")} />
      <TextField label="Email" type="email" {...field("email")} />
      <TextField label="Phone" type="tel" {...field("phone")} />
      <Problem>{error}</Problem>
      <div className={parts.ends}>
        <Button look="main" type="submit" disabled={busy}>
          {person ? "Save person" : "Add person"}
        </Button>
        {person ? <DeleteButton what={person.name} work={() => deleteContact(person.id)} onDone={onDone} /> : null}
      </div>
    </form>
  );
}
