import { asService } from "@/db/client";
import { now } from "@/server/clock";
import { isFromGitHub, readGone, readPush } from "@/server/github/api";
import { disconnectRepos, takePush } from "@/server/github/sync";

/** GitHub's messages. Only signed ones are read. */
export async function POST(request: Request): Promise<Response> {
  const body = await request.text();
  if (!isFromGitHub(body, request.headers.get("x-hub-signature-256"))) {
    return new Response("Not signed by GitHub", { status: 401 });
  }
  const event = request.headers.get("x-github-event") ?? "";
  if (event === "push") {
    const push = readPush(JSON.parse(body));
    if (push) await asService((tx) => takePush(tx, push.repo, push.commits, now()));
  } else if (event.startsWith("installation")) {
    const gone = readGone(event, JSON.parse(body));
    if (gone) await asService((tx) => disconnectRepos(tx, gone.installationId, gone.names));
  }
  return new Response(null, { status: 204 });
}
