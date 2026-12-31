"use client";

import { useState, type FormEvent } from "react";
import { formatDate, formatMinutes } from "@/domain/time";
import type { Terms } from "@/server/people";
import type { PendingInvite, Role, Teammate } from "@/server/team";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { approve, createInvite, endInvite, remove, reopen, setRole } from "./actions";
import styles from "./team.module.css";
import { sayTerms, TermsForm } from "./terms-form";

const ROLE_NAMES: Record<Role, string> = { owner: "Owner", manager: "Manager", member: "Member" };

type Props = {
  people: Teammate[];
  invites: PendingInvite[];
  me: string;
  myRole: Role;
  monday: string;
  /** What each person is paid and their week, by person. Only whoever runs the workspace gets them. */
  terms?: Record<string, Terms>;
  currency?: string;
};

export function TeamList({ people, invites, me, myRole, monday, terms, currency = "USD" }: Props) {
  const [inviting, setInviting] = useState(false);
  const [leaving, setLeaving] = useState<Teammate | null>(null);
  const [paying, setPaying] = useState<Teammate | null>(null);
  const isOwner = myRole === "owner";

  return (
    <>
      <section className={styles.list}>
        <div className={styles.head}>
          <h2>Your team</h2>
          {isOwner ? (
            <Button look="main" onClick={() => setInviting(true)}>
              Invite someone
            </Button>
          ) : null}
        </div>
        <ul className={myRole === "member" ? styles.plain : undefined}>
          {people.map((person) => (
            <PersonRow
              key={person.userId}
              person={person}
              isMe={person.userId === me}
              myRole={myRole}
              monday={monday}
              about={terms && person.role ? sayTerms(terms[person.userId], currency) : null}
              onPay={() => setPaying(person)}
              onRemove={() => setLeaving(person)}
            />
          ))}
        </ul>
      </section>
      {invites.length ? (
        <section className={styles.invited}>
          <h2>Invited</h2>
          <ul>
            {invites.map((invite) => (
              <InviteRow key={invite.id} invite={invite} />
            ))}
          </ul>
        </section>
      ) : null}
      <Dialog open={inviting} onClose={() => setInviting(false)} title="Invite someone">
        <InviteForm />
      </Dialog>
      <Dialog open={leaving !== null} onClose={() => setLeaving(null)} title={`Remove ${leaving?.name}?`}>
        {leaving ? <RemoveForm person={leaving} onDone={() => setLeaving(null)} /> : null}
      </Dialog>
      <Dialog open={paying !== null} onClose={() => setPaying(null)} title={`Pay and hours of ${paying?.name}`}>
        {paying ? (
          <TermsForm userId={paying.userId} terms={terms?.[paying.userId]} onDone={() => setPaying(null)} />
        ) : null}
      </Dialog>
    </>
  );
}

type RowProps = {
  person: Teammate;
  isMe: boolean;
  myRole: Role;
  monday: string;
  /** Their pay and week in words. Null when this person may not see it. */
  about: string | null;
  onPay: () => void;
  onRemove: () => void;
};

function PersonRow({ person, isMe, myRole, monday, about, onPay, onRemove }: RowProps) {
  const { run, busy, error } = useAction();
  const { userId, name, minutes } = person;

  return (
    <li className={styles.row}>
      <div className={styles.who}>
        <b>{name}</b>
        {isMe ? <small>You</small> : null}
        {about ? <small>{about}</small> : null}
      </div>
      {person.role === null ? (
        <span className={styles.roleName}>Left the team</span>
      ) : myRole === "owner" ? (
        <SelectField
          label={`Role of ${name}`}
          className={styles.role}
          value={person.role}
          disabled={busy}
          onChange={(event) => run(() => setRole({ userId, role: event.target.value as Role }))}
        >
          <RoleOptions roles={["owner", "manager", "member"]} />
        </SelectField>
      ) : (
        <span className={styles.roleName}>{ROLE_NAMES[person.role]}</span>
      )}
      <span className={styles.hours}>
        {minutes === null ? null : (
          <>
            <b>{formatMinutes(minutes)}</b> this week
          </>
        )}
      </span>
      {myRole === "member" ? null : (
        <div className={styles.acts}>
          {person.waitingMinutes ? (
            <Button disabled={busy} onClick={() => run(() => approve({ userId, monday }))}>
              Approve {formatMinutes(person.waitingMinutes)}
            </Button>
          ) : null}
          {person.approved ? <span>Approved</span> : null}
          {person.canReopen ? (
            <Button look="text" disabled={busy} onClick={() => run(() => reopen({ userId, monday }))}>
              Reopen week
            </Button>
          ) : null}
          {about ? (
            <Button look="text" onClick={onPay}>
              Pay and hours
            </Button>
          ) : null}
          {myRole === "owner" && person.role ? (
            <Button look="text" className={styles.remove} onClick={onRemove}>
              Remove
            </Button>
          ) : null}
        </div>
      )}
      <div className={styles.problem}>
        <Problem>{error}</Problem>
      </div>
    </li>
  );
}

const RoleOptions = ({ roles }: { roles: Role[] }) =>
  roles.map((role) => (
    <option key={role} value={role}>
      {ROLE_NAMES[role]}
    </option>
  ));

function InviteRow({ invite }: { invite: PendingInvite }) {
  const { run, busy, error } = useAction();
  return (
    <li className={styles.invite}>
      <b>{invite.email}</b>
      <span>{ROLE_NAMES[invite.role]}</span>
      <span>Link works until {formatDate(invite.expiresOn)}</span>
      <Button look="text" disabled={busy} onClick={() => run(() => endInvite({ id: invite.id }))}>
        Cancel invite
      </Button>
      <div className={styles.problem}>
        <Problem>{error}</Problem>
      </div>
    </li>
  );
}

function InviteForm() {
  const [email, setEmail] = useState("");
  const [role, setInviteRole] = useState<Role>("member");
  const [link, setLink] = useState<string | null>(null);
  const { run, busy, error } = useAction();

  if (link) return <InviteLink link={link} />;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    run(() => createInvite({ email, role }), setLink);
  };
  return (
    <form className={styles.form} noValidate onSubmit={submit}>
      <TextField
        label="Their email"
        type="email"
        hint="They join by signing in with this address."
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <SelectField
        label="Their role"
        hint="A member logs their own time. A manager also approves time and handles clients and invoices."
        value={role}
        onChange={(event) => setInviteRole(event.target.value as Role)}
      >
        <RoleOptions roles={["member", "manager"]} />
      </SelectField>
      <Problem>{error}</Problem>
      <Button type="submit" look="main" disabled={busy}>
        Make invite link
      </Button>
    </form>
  );
}

function InviteLink({ link }: { link: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = () =>
    navigator.clipboard.writeText(link).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return (
    <div className={styles.form}>
      <p>Send this to them. It works for 7 days.</p>
      <TextField label="Invite link" readOnly value={link} onFocus={(event) => event.target.select()} />
      <Problem>{copied === false ? "Select the link and copy it yourself." : null}</Problem>
      <div className={styles.copy}>
        <Button look="main" onClick={copy}>
          Copy
        </Button>
        <span role="status">{copied ? "Copied" : ""}</span>
      </div>
    </div>
  );
}

function RemoveForm({ person, onDone }: { person: Teammate; onDone: () => void }) {
  const { run, busy, error } = useAction();
  return (
    <div className={styles.form}>
      <p>They can no longer open this workspace. The time they logged stays, and a running timer is stopped.</p>
      <Problem>{error}</Problem>
      <Button look="main" disabled={busy} onClick={() => run(() => remove({ userId: person.userId }), onDone)}>
        Remove {person.name}
      </Button>
    </div>
  );
}
