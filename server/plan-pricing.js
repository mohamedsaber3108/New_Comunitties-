// One definition of "does this plan have a price" for the whole server.
//
// Plans ship with EMPTY prices: the owner enters them in Admin -> Billing. The
// database stores whole EGP in two integer columns, so "price not set" is the
// value 0 on a plan that is not the free plan. The ONLY free plan is the one
// with code "free". Any other plan with 0 for a billing cycle has no price for
// that cycle and must never be sold or granted as if it were free.
export const FREE_PLAN_CODE = "free";

export const isFreePlan = (plan) => !!plan && plan.code === FREE_PLAN_CODE;

export const priceOf = (plan, cycle) => (cycle === "yearly" ? plan.yearlyEgp : plan.monthlyEgp);

// True when the cycle can be bought: the free plan, or a price above zero.
export const hasPrice = (plan, cycle) => isFreePlan(plan) || Number(priceOf(plan, cycle)) > 0;

// Shown on the public site only when it is the free plan or at least one cycle has a price.
export const isListed = (plan) => !!plan && (isFreePlan(plan) || hasPrice(plan, "monthly") || hasPrice(plan, "yearly"));

// Fields added to the public and admin plan JSON.
export const pricingFlags = (plan) => ({
  isFree: isFreePlan(plan),
  monthlyAvailable: hasPrice(plan, "monthly"),
  yearlyAvailable: hasPrice(plan, "yearly"),
  priceSet: isListed(plan),
});

// Whether the seed fills in the launch placeholder prices (149, 349, 1499 and
// the yearly ones). Production ships with EMPTY prices unless the operator sets
// SEED_PLAN_PRICES=true; tests and local development keep the placeholders so
// the existing suites have paid plans to work with.
export function seedPlanPrices(env = process.env) {
  const v = String(env.SEED_PLAN_PRICES ?? "").toLowerCase();
  if (["true", "1", "yes"].includes(v)) return true;
  if (["false", "0", "no"].includes(v)) return false;
  return env.NODE_ENV !== "production";
}
