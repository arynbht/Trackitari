import { Link } from "@/ui/link";
import { Empty } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import parts from "./parts.module.css";

/** An address that leads to nothing, such as one kept from before something was removed. */
export function Gone({ what }: { what: "client" | "project" }) {
  return (
    <main>
      <PageTop here="/clients" title={`That ${what} isn't here.`} />
      <div className={parts.gone}>
        <Empty action={<Link href="/clients">See your clients</Link>}>It may have been removed.</Empty>
      </div>
    </main>
  );
}
