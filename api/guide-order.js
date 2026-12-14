// Cash on delivery for the sibling guides (print and komplet). PDF is card-only.
// Plan ids are slug-prefixed (meni-1-3-print), never 652's pdf/print/komplet/bf.
const { json, readBody, notifySeller } = require("../lib/orders");
const { pushAlekstonOrder } = require("../lib/alekston");
const { sendOrderConfirmation } = require("../lib/email");
const { sendMetaEvent, clientIp, userAgent } = require("../lib/meta");
const { parseGuideOrder, guideOrderPayload } = require("../lib/guides");

function clean(value, max) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Методот не е дозволен." });
  try {
    const body = await readBody(req);
    const parsed = parseGuideOrder(body, "door");
    if (parsed.error) return json(res, parsed.ignored ? 200 : 400, { error: parsed.error });
    if (body.dryRun === true || body.dryRun === "1") {
      return json(res, 200, {
        ok: true,
        dryRun: true,
        price: parsed.plan.price,
        label: parsed.plan.label,
        plan: parsed.plan.id,
        slug: parsed.guide.slug
      });
    }
    const eventId = clean(body.eventId, 100) || ("door-" + parsed.plan.id + "-" + Date.now());
    const payload = guideOrderPayload(parsed.guide, parsed.plan, parsed.order, "door");
    payload.eventId = eventId;
    const sent = await notifySeller(payload);
    await sendOrderConfirmation(payload);
    const alekston = await pushAlekstonOrder(payload);
    await sendMetaEvent({
      eventName: "Purchase",
      eventId: eventId,
      sourceUrl: payload.sourceUrl,
      email: payload.email,
      phone: payload.phone,
      clientIp: clientIp(req),
      userAgent: userAgent(req),
      customData: {
        content_name: payload.contentName,
        content_ids: [payload.contentId],
        content_type: "product",
        value: payload.price,
        currency: "MKD"
      }
    }).catch(function () {});
    if (!alekston.ok && !alekston.skipped) {
      return json(res, 502, { error: alekston.error || "Нарачката не се запиша." });
    }
    if (!sent && !alekston.ok) {
      return json(res, 503, { error: "Нарачките на врата моментално не се примаат." });
    }
    return json(res, 200, {
      ok: true,
      price: payload.price,
      label: payload.label,
      plan: payload.plan,
      eventId: eventId
    });
  } catch (error) {
    return json(res, 502, { error: "Нарачката не помина. Пробај повторно." });
  }
};
