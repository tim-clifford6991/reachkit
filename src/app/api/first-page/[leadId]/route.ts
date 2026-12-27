// The waiting screen's small question: has anything moved. The answer names a stage and nothing of the lead.
import { adapter } from "../../_adapter";
import { flowAllowed } from "@/lib/free-page/switch";
import { flowStateOf, markOf } from "@/lib/free-page/state";
import { leadStore } from "@/lib/mail/leads/store";

export const dynamic = "force-dynamic";

const LEAD_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const GET = adapter("GET /api/first-page/[leadId]", async (_request: Request, context: { params: Promise<{ leadId: string }> }): Promise<Response> => {
  const { leadId } = await context.params;
  const none = () => Response.json({ error: "not_found" }, { status: 404 });
  if (!LEAD_ID.test(leadId)) return none();
  const read = await leadStore().readLead(leadId);
  if (!read.ok) throw new Error("free page: lead read failed");
  if (read.lead?.flow !== true || !(await flowAllowed(read.lead.domain))) return none();
  return Response.json({ at: markOf(await flowStateOf(read.lead, new Date())) }, { headers: { "Cache-Control": "no-store" } });
});
