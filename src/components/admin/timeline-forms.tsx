"use client";

import { createContext, useActionState, useContext, useId, useState, type ReactNode } from "react";

import { timelineAction, type TimelineState } from "@/app/admin/timelines/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { keepValues } from "@/components/ui/keep-values";
import { Label } from "@/components/ui/label";

const selectClass =
  "h-11 w-full rounded-xl border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30";
const words = (v: string) => v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, " ");

const Announce = createContext<(message: string | null) => void>(() => undefined);

/** Confirmations stay here: a verified fact leaves the list, and its own row with it. */
export function TimelineNotices({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  return (
    <Announce.Provider value={setMessage}>
      <div role="status" className={message ? "rounded-2xl border border-lime p-3 text-sm" : ""}>
        {message}
      </div>
      {children}
    </Announce.Provider>
  );
}

function useTimelineAction() {
  const announce = useContext(Announce);
  return useActionState<TimelineState, FormData>(async (prev, formData) => {
    const result = await timelineAction(prev, formData);
    announce(result?.ok ? result.message : null);
    return result;
  }, null);
}

function Problem({ state }: { state: TimelineState }) {
  if (!state || state.ok) return null;
  return (
    <p role="alert" className="text-sm font-medium text-destructive">
      {state.message}
    </p>
  );
}

type Option = { id: string; name: string };

function Choice({
  label,
  name,
  options,
  empty,
  defaultValue,
}: {
  label: string;
  name: string;
  options: Option[];
  empty?: string;
  defaultValue?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select id={id} name={name} defaultValue={defaultValue ?? ""} className={selectClass}>
        {empty !== undefined && <option value="">{empty}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </div>
  );
}

function Field({
  label,
  name,
  placeholder,
  hint,
}: {
  label: string;
  name: string;
  placeholder?: string;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={name}
        placeholder={placeholder}
        autoComplete="off"
        aria-describedby={hint ? `${id}-h` : undefined}
        className="h-11"
      />
      {hint && (
        <p id={`${id}-h`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

const asOptions = (values: readonly string[]) => values.map((v) => ({ id: v, name: words(v) }));

function SourceFields({ sources }: { sources: Option[] }) {
  return (
    <fieldset className="grid gap-3 rounded-2xl border p-4 sm:grid-cols-2">
      <legend className="px-1 text-sm font-semibold">Where does it say so?</legend>
      <Choice label="Source" name="sourceId" options={sources} empty="Choose a source…" />
      <Field label="Page or section" name="locator" placeholder="p. 42" />
      <Field label="…or a new source: title" name="newTitle" />
      <Field label="New source: web address (optional)" name="newUrl" placeholder="https://" />
    </fieldset>
  );
}

function AddForm({
  title,
  intent,
  sources,
  children,
}: {
  title: string;
  intent: string;
  sources?: Option[];
  children: ReactNode;
}) {
  const [state, act, pending] = useTimelineAction();
  return (
    <details className="rounded-2xl border p-4">
      <summary className="cursor-pointer font-semibold">{title}</summary>
      <form onSubmit={keepValues(act)} className="mt-4 space-y-4">
        <input type="hidden" name="intent" value={intent} />
        <div className="grid gap-3 sm:grid-cols-2">{children}</div>
        {sources && <SourceFields sources={sources} />}
        <Button type="submit" variant="lime" disabled={pending}>
          {pending ? "Saving…" : title}
        </Button>
        <Problem state={state} />
      </form>
    </details>
  );
}

const DATE_HINT = "As the source gives it: 1884, c. 1500, 18 October 1884, 14th century, 500 BCE.";
const Certainty = ({ certainties }: { certainties: readonly string[] }) => (
  <Choice
    label="How certain is it?"
    name="certainty"
    options={asOptions(certainties)}
    defaultValue="DOCUMENTED"
  />
);

export function EventForm(props: {
  types: readonly string[];
  certainties: readonly string[];
  realms: Option[];
  places: Option[];
  sources: Option[];
}) {
  return (
    <AddForm title="Add an event" intent="event" sources={props.sources}>
      <Field label="What happened" name="title" />
      <Field label="Date" name="date" hint={DATE_HINT} />
      <Choice
        label="Kind of event"
        name="type"
        options={asOptions(props.types)}
        defaultValue="POLITICAL"
      />
      <Certainty certainties={props.certainties} />
      <Choice label="Part of the story of" name="realmId" options={props.realms} empty="No state" />
      <Choice label="Where" name="locationId" options={props.places} empty="No place" />
    </AddForm>
  );
}

export function ReignForm(props: {
  people: Option[];
  offices: Option[];
  certainties: readonly string[];
  sources: Option[];
}) {
  return (
    <AddForm title="Add a reign or term" intent="reign" sources={props.sources}>
      <Choice label="Person" name="personId" options={props.people} empty="Choose…" />
      <Choice label="Office" name="officeId" options={props.offices} empty="Choose…" />
      <Field label="From" name="start" hint={DATE_HINT} />
      <Field label="To" name="end" hint="Leave empty if the source gives no end." />
      <Field label="Number in the line (if the source counts)" name="ordinal" placeholder="31" />
      <Certainty certainties={props.certainties} />
    </AddForm>
  );
}

export function FamilyForm(props: {
  people: Option[];
  certainties: readonly string[];
  sources: Option[];
}) {
  return (
    <AddForm title="Add a family link" intent="family" sources={props.sources}>
      <Choice label="First person" name="fromId" options={props.people} empty="Choose…" />
      <Choice
        label="Relationship"
        name="type"
        options={[
          { id: "PARENT_OF", name: "is a parent of" },
          { id: "SPOUSE_OF", name: "is a spouse of" },
        ]}
        defaultValue="PARENT_OF"
      />
      <Choice label="Second person" name="toId" options={props.people} empty="Choose…" />
      <Certainty certainties={props.certainties} />
    </AddForm>
  );
}

export function PositionForm(props: {
  subjects: Option[];
  certainties: readonly string[];
  sources: Option[];
}) {
  return (
    <AddForm title="Add a position" intent="position" sources={props.sources}>
      <Choice label="Place or state" name="entityId" options={props.subjects} empty="Choose…" />
      <Certainty certainties={props.certainties} />
      <Field label="Latitude (degrees)" name="latitude" placeholder="0.3476" />
      <Field label="Longitude (degrees)" name="longitude" placeholder="32.5825" />
    </AddForm>
  );
}

export function BorderForm(props: { realms: Option[]; licenses: Option[] }) {
  const id = useId();
  return (
    <AddForm title="Add a border file" intent="border">
      <Choice label="State" name="entityId" options={props.realms} empty="Choose…" />
      <Field label="What it shows" name="label" placeholder="Extent around 1880" />
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor={`${id}-f`}>GeoJSON file (areas, up to 2 MB)</Label>
        <Input
          id={`${id}-f`}
          name="file"
          type="file"
          accept=".geojson,.json,application/geo+json,application/json"
          className="text-sm"
        />
      </div>
      <Field label="From" name="start" hint={DATE_HINT} />
      <Field label="To" name="end" />
      <Field label="Dataset or atlas" name="sourceName" />
      <Field label="Its web address (optional)" name="sourceUrl" placeholder="https://" />
      <Choice label="Licence" name="licenseId" options={props.licenses} empty="Choose…" />
      <Field label="Attribution" name="attribution" />
      <label className="flex items-start gap-2 text-sm sm:col-span-2">
        <input
          type="checkbox"
          name="exact"
          value="yes"
          className="mt-0.5 size-4 accent-[var(--primary)]"
        />
        This was a surveyed or treaty border. Otherwise it is drawn dashed and called approximate.
      </label>
    </AddForm>
  );
}

export function FactDecision({
  claimId,
  statement,
  verification,
  certainty,
  certainties,
}: {
  claimId: string;
  statement: string;
  verification: string;
  certainty: string;
  certainties: readonly string[];
}) {
  const [state, act, pending] = useTimelineAction();
  const id = useId();
  return (
    <form onSubmit={keepValues(act)} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="intent" value="decide" />
      <input type="hidden" name="claimId" value={claimId} />
      {verification !== "VERIFIED" && (
        <>
          <label htmlFor={id} className="sr-only">
            How certain is “{statement}”?
          </label>
          <select
            id={id}
            name="certainty"
            defaultValue={certainty}
            className="h-9 rounded-full border border-input bg-transparent px-3 text-xs dark:bg-input/30"
          >
            {certainties.map((c) => (
              <option key={c} value={c}>
                {words(c)}
              </option>
            ))}
          </select>
          <Button
            type="submit"
            name="decision"
            value="VERIFIED"
            size="sm"
            variant="lime"
            disabled={pending}
            aria-label={`Verify: ${statement}`}
          >
            Verify
          </Button>
        </>
      )}
      <Button
        type="submit"
        name="decision"
        value={verification === "UNVERIFIED" ? "REJECTED" : "UNVERIFIED"}
        size="sm"
        variant="ghost"
        disabled={pending}
        aria-label={`${verification === "UNVERIFIED" ? "Reject" : "Return to unverified"}: ${statement}`}
      >
        {verification === "UNVERIFIED" ? "Reject" : "Return to unverified"}
      </Button>
      <Problem state={state} />
    </form>
  );
}

export function OfficeForm({
  office,
  realms,
  types,
}: {
  office: { id: string; name: string; type: string; realm: { id: string } | null };
  realms: Option[];
  types: readonly string[];
}) {
  const [state, act, pending] = useTimelineAction();
  const id = useId();
  return (
    <form onSubmit={keepValues(act)} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="intent" value="office" />
      <input type="hidden" name="officeId" value={office.id} />
      <label htmlFor={`${id}-r`} className="sr-only">
        State of the office “{office.name}”
      </label>
      <select
        id={`${id}-r`}
        name="realmId"
        defaultValue={office.realm?.id ?? ""}
        className="h-9 rounded-full border border-input bg-transparent px-3 text-xs dark:bg-input/30"
      >
        <option value="">Not assigned</option>
        {realms.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
      <label htmlFor={`${id}-t`} className="sr-only">
        Kind of the office “{office.name}”
      </label>
      <select
        id={`${id}-t`}
        name="type"
        defaultValue={office.type}
        className="h-9 rounded-full border border-input bg-transparent px-3 text-xs dark:bg-input/30"
      >
        {types.map((t) => (
          <option key={t} value={t}>
            {words(t)}
          </option>
        ))}
      </select>
      <Button
        type="submit"
        size="sm"
        variant="outline"
        disabled={pending}
        aria-label={`Save the office “${office.name}”`}
      >
        Save
      </Button>
      <Problem state={state} />
    </form>
  );
}

export function BorderDecision({
  id,
  label,
  status,
}: {
  id: string;
  label: string;
  status: string;
}) {
  const [state, act, pending] = useTimelineAction();
  return (
    <form action={act} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="boundaryId" value={id} />
      {status !== "APPROVED" && (
        <Button
          type="submit"
          name="intent"
          value="border_approve"
          size="sm"
          variant="lime"
          disabled={pending}
          aria-label={`Approve for the map: ${label}`}
        >
          Approve for the map
        </Button>
      )}
      {status !== "REJECTED" && (
        <Button
          type="submit"
          name="intent"
          value="border_reject"
          size="sm"
          variant="ghost"
          disabled={pending}
          aria-label={`Reject: ${label}`}
        >
          {status === "APPROVED" ? "Take off the map" : "Reject"}
        </Button>
      )}
      <Problem state={state} />
    </form>
  );
}
