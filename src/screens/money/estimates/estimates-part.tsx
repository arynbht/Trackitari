import { useLoad } from "@/ui/app";
import { Link } from "@/ui/link";
import { Part } from "@/ui/part";
import { loadEstimates } from "./estimate-actions";
import { headline } from "./estimate-words";
import s from "./estimates.module.css";

/** The way from Money to the estimates, with what is waiting. */
export function EstimatesPart() {
  const { data } = useLoad(loadEstimates);
  if (!data) return null;
  return (
    <Part title="Estimates" why="What a job will cost, before you start it.">
      <p>{headline(data)}</p>
      <Link href={data.length ? "/money/estimates" : "/money/estimates/new"} className={s.back}>
        {data.length ? "See your estimates" : "Write an estimate"}
      </Link>
    </Part>
  );
}
