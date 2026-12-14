const { json, stripeRequest, PLANS, denarLabel, isForeignSession } = require("../lib/orders");
const { recordPaidSession } = require("../lib/recordPaid");
const { sessionView } = require("../lib/guides");

function sessionId(req) {
  const fromQuery = req.query && (req.query.session_id || req.query.sessionId);
  if (fromQuery) return String(fromQuery);
  try {
    const url = new URL(req.url, "https://svetnadecata.com");
    return url.searchParams.get("session_id") || "";
  } catch (error) {
    return "";
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "Методот не е дозволен." });
  const id = sessionId(req);
  if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return json(res, 400, { error: "Нема уплата за приказ." });

  try {
    const session = await stripeRequest("checkout/sessions/" + id, null, "GET");
    const foreign = isForeignSession(session); // another site's session: show nothing, record nothing
    const guideView = foreign ? null : sessionView(session);
    if (guideView) {
      const recorded = await recordPaidSession(session);
      const alekstonError = !recorded.ok && !recorded.already
        ? (recorded.error || "Alekston не ја прими нарачката.")
        : "";
      return json(res, 200, Object.assign({}, guideView, { alekston: alekstonError ? "failed" : "ok" }));
    }
    const plan = foreign ? null : PLANS[session.metadata && session.metadata.plan] || null;
    const paid = !foreign && session.payment_status === "paid";
    const name = (session.metadata && session.metadata.customer_name) || "";
    let alekstonError = "";
    if (paid && plan) {
      const recorded = await recordPaidSession(session);
      if (!recorded.ok && !recorded.already) alekstonError = recorded.error || "Alekston не ја прими нарачката.";
    }
    const paidPrice = session.amount_total != null ? Math.round(Number(session.amount_total) / 100) : (plan ? plan.price : 0);
    return json(res, 200, {
      paid: paid,
      id: plan ? plan.id : "",
      plan: plan ? plan.id : "",
      name: plan ? plan.name : "",
      label: plan ? denarLabel(paidPrice) : "",
      price: paidPrice,
      buyer: name.split(" ")[0] || "",
      eventId: "stripe-" + id,
      alekston: alekstonError ? "failed" : "ok"
    });
  } catch (error) {
    return json(res, 502, { error: error.publicMessage || "Не можеме да ја провериме уплатата." });
  }
};
