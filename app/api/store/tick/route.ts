export const dynamic = "force-dynamic";

/**
 * Open pages used to start the email check from here. On Cloudflare the scheduler (cf-worker.mjs)
 * reads the mailbox every 10 seconds with or without visitors, and work started by a page could be
 * cut off half way through an email. The route stays so pages that still call it get an answer.
 */
export async function POST() {
  return Response.json({ started: false });
}
