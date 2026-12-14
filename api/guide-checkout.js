// Stripe Checkout for a sibling guide. PDF, print and komplet can be paid by card,
// same as 652. metadata.product is the slug and metadata.plan is slug-prefixed,
// so recordPaid / download never treat the session as 652.
const { json, readBody, allowedOrigin, stripeRequest, SITE_TAG } = require("../lib/orders");
const { parseGuideOrder } = require("../lib/guides");

const LANDING_META = [
  ["path", "l_path"],
  ["utm_source", "l_us"],
  ["utm_medium", "l_um"],
  ["utm_campaign", "l_uc"],
  ["utm_content", "l_uct"],
  ["utm_term", "l_ut"],
  ["fbclid", "l_fb"]
];

function landingMeta(landing) {
  const out = {};
  LANDING_META.forEach((pair) => {
    const value = landing && landing[pair[0]] != null ? String(landing[pair[0]]).trim() : "";
    if (!value) return;
    out[pair[1]] = value.slice(0, pair[0] === "fbclid" ? 450 : 200);
  });
  if (out.l_path && !/^\/[\w\-\/.]*$/.test(out.l_path)) delete out.l_path;
  return out;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Методот не е дозволен." });
  try {
    const body = await readBody(req);
    const parsed = parseGuideOrder(body, "stripe");
    if (parsed.error) return json(res, parsed.ignored ? 200 : 400, { error: parsed.error });
    const headerOrigin = req.headers.origin || "";
    const referer = req.headers.referer || req.headers.referrer || "";
    let refererOrigin = "";
    try { if (referer) refererOrigin = new URL(referer).origin; } catch (error) { refererOrigin = ""; }
    const origin = allowedOrigin(body.origin) || allowedOrigin(headerOrigin) || allowedOrigin(refererOrigin);
    if (!origin) return json(res, 400, { error: "Нарачката мора да тргне од страницата." });

    const { guide, plan, order } = parsed;
    const lmeta = landingMeta(order.landing);
    const landingJson = order.landing
      ? JSON.stringify(Object.assign({}, order.landing, { url: undefined, referrer: undefined })).slice(0, 490)
      : "";
    const metadata = Object.assign({
      site: SITE_TAG,
      product: guide.slug,
      plan: plan.id,
      customer_name: order.name,
      phone: order.phone,
      city: order.city,
      address: order.address,
      note: order.note,
      landing: landingJson
    }, lmeta);

    if (body.dryRun === true || body.dryRun === "1") {
      return json(res, 200, {
        ok: true,
        dryRun: true,
        amount: plan.amount,
        price: plan.price,
        metadata: metadata
      });
    }

    const params = {
      mode: "payment",
      locale: "auto",
      customer_email: order.email,
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "mkd",
      "line_items[0][price_data][unit_amount]": String(Math.max(plan.amount, 5000)),
      "line_items[0][price_data][product_data][name]": plan.stripeName,
      cancel_url: origin + "/" + guide.slug + "?payment=cancel#naracka",
      success_url: origin + "/thanks.html?session_id={CHECKOUT_SESSION_ID}"
    };
    Object.keys(metadata).forEach((key) => {
      if (metadata[key]) params["metadata[" + key + "]"] = metadata[key];
    });
    params["payment_intent_data[metadata][site]"] = SITE_TAG;
    params["payment_intent_data[metadata][product]"] = guide.slug;
    params["payment_intent_data[metadata][plan]"] = plan.id;
    params["payment_intent_data[description]"] = plan.stripeName;
    if (plan.physical) {
      params["payment_intent_data[shipping][name]"] = order.name;
      params["payment_intent_data[shipping][address][line1]"] = order.address;
      params["payment_intent_data[shipping][address][city]"] = order.city;
      params["payment_intent_data[shipping][address][country]"] = "MK";
    }

    const session = await stripeRequest("checkout/sessions", params);
    if (!session.url) return json(res, 502, { error: "Stripe не врати страница за плаќање." });
    console.log("guide-checkout", guide.slug, session.id, plan.id);
    return json(res, 200, { url: session.url, id: session.id });
  } catch (error) {
    const message = error.publicMessage || "Плаќањето не помина. Пробај повторно.";
    return json(res, error.publicMessage === "Плаќањето со картичка сè уште не е вклучено." ? 503 : 502, { error: message });
  }
};
